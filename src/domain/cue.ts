import type { SplitTrack, TrackTags } from './types';

export const CUE_FRAMES_PER_SECOND = 75;
/** Un inicio más corto que esto suele ser silencio, no una pista oculta. */
const HIDDEN_TRACK_SECONDS = 2;

export type CueTrack = {
  number: number;
  title: string;
  performer: string;
  isrc: string;
  /** INDEX 01, en cuadros CUE. */
  start: number;
};

export type CueFile = {
  name: string;
  tracks: CueTrack[];
  /** Nombre del propio `.cue`, si solo describe este audio. */
  cueName?: string;
  /** Solo si se unen varios CUE numerados por disco. */
  disc?: number;
};

export type CueSheet = {
  title: string;
  performer: string;
  genre: string;
  date: string;
  disc?: number;
  files: CueFile[];
  /** Números de las pistas que no son de audio. */
  skipped: number[];
};

export class CueError extends Error {
  constructor(
    readonly code: 'INVALID_CUE' | 'CUE_MISMATCH',
    message: string,
  ) {
    super(message);
    this.name = 'CueError';
  }
}

export const CUE_ENCODINGS = [
  ['utf-8', 'Unicode (UTF-8)'],
  ['utf-16le', 'Unicode (UTF-16)'],
  ['windows-1252', 'Europa occidental'],
  ['windows-1250', 'Europa central'],
  ['windows-1251', 'Cirílico'],
  ['windows-1253', 'Griego'],
  ['windows-1254', 'Turco'],
  ['shift_jis', 'Japonés'],
  ['gb18030', 'Chino simplificado'],
  ['big5', 'Chino tradicional'],
  ['euc-kr', 'Coreano'],
] as const;

/** Muchos CUE no declaran su codificación: BOM, UTF-8 estricto y, si falla, Windows-1252. */
export function detectCueEncoding(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return 'utf-8';
  } catch {
    return 'windows-1252';
  }
}

const unquote = (text: string) => /^"(.*)"$/.exec(text)?.[1] ?? text;

function parseIndexTime(text: string): number | null {
  const match = /^(\d+):(\d{1,2}):(\d{1,2})$/.exec(text);
  if (!match) return null;
  const [minutes, seconds, frames] = match.slice(1).map(Number) as [number, number, number];
  if (seconds >= 60 || frames >= CUE_FRAMES_PER_SECOND) return null;
  return (minutes * 60 + seconds) * CUE_FRAMES_PER_SECOND + frames;
}

export function parseCue(text: string): CueSheet {
  const sheet: CueSheet = { title: '', performer: '', genre: '', date: '', files: [], skipped: [] };
  let file: CueFile | undefined;
  let track: CueTrack | undefined;
  let isAudio = true;

  text.split(/\r\n|\r|\n/).forEach((line, lineIndex) => {
    const [, command = '', rest = ''] = /^\s*(\S+)\s*(.*?)\s*$/.exec(line) ?? [];
    switch (command.toUpperCase()) {
      case 'FILE': {
        const name = /^"(.*)"/.exec(rest)?.[1] ?? rest.replace(/\s+\S+$/, '');
        // Algunos programas repiten el mismo FILE delante de cada pista.
        file = sheet.files.find((other) => other.name === name);
        if (!file) sheet.files.push((file = { name, tracks: [] }));
        break;
      }
      case 'TRACK': {
        const [number = '', type = ''] = rest.split(/\s+/);
        isAudio = type.toUpperCase() === 'AUDIO';
        track = { number: Number.parseInt(number, 10) || 0, title: '', performer: '', isrc: '', start: 0 };
        if (!isAudio) sheet.skipped.push(track.number);
        break;
      }
      case 'TITLE':
        (track ?? sheet).title = unquote(rest);
        break;
      case 'PERFORMER':
        (track ?? sheet).performer = unquote(rest);
        break;
      case 'ISRC':
        if (track) track.isrc = unquote(rest);
        break;
      case 'INDEX': {
        const [index = '', time = ''] = rest.split(/\s+/);
        // La pista pertenece al archivo donde está su INDEX 01, no a donde se declara.
        if (Number(index) !== 1 || !track || !isAudio) break;
        const start = parseIndexTime(time);
        if (start === null) throw new CueError('INVALID_CUE', `Línea ${lineIndex + 1}: el tiempo «${time}» no es válido.`);
        if (!file) throw new CueError('INVALID_CUE', 'No indica a qué archivo de audio corresponde.');
        track.start = start;
        file.tracks.push(track);
        break;
      }
      case 'REM': {
        const [, key = '', value = ''] = /^(\S+)\s+(.*)$/.exec(rest) ?? [];
        if (key.toUpperCase() === 'GENRE') sheet.genre = unquote(value);
        else if (key.toUpperCase() === 'DATE') sheet.date = unquote(value);
        else if (key.toUpperCase() === 'DISCNUMBER') sheet.disc = Number.parseInt(unquote(value), 10) || undefined;
      }
    }
  });

  sheet.files = sheet.files.filter(({ tracks }) => tracks.length > 0);
  if (sheet.files.length === 0) throw new CueError('INVALID_CUE', 'No contiene ninguna pista de audio.');
  return sheet;
}

const stem = (name: string) =>
  name
    .replace(/^.*[\\/]/, '')
    .replace(/\.[^.]+$/, '')
    .normalize('NFC')
    .toLowerCase();

const PART_SUFFIX = /[\s([{,:-]*(?:\b(?:disc|disk|disco|cd|lp|pt|part|parte|vol|side|cara|lado))?[\s.#]*$/i;

/** `Álbum (CD 1)` y `Álbum (CD 2)` son `Álbum`. */
function commonTitle(titles: string[]) {
  const [first = '', ...others] = titles.filter(Boolean);
  if (others.every((title) => title === first)) return first;
  let length = 0;
  while (length < first.length && others.every((title) => title[length] === first[length])) length++;
  return first.slice(0, length).replace(PART_SUFFIX, '') || first;
}

/** Une los CUE de un mismo álbum. `cueNames` va en el mismo orden que `sheets`. */
export function mergeSheets(sheets: CueSheet[], cueNames: string[]): CueSheet {
  const files = sheets.flatMap((sheet, index) =>
    sheet.files.map((file) => ({ ...file, cueName: sheet.files.length === 1 ? cueNames[index] : undefined })),
  );
  if (sheets.length === 1) return { ...sheets[0]!, files };

  const numbers = files.flatMap(({ tracks }) => tracks.map(({ number }) => number));
  const discs = sheets.map(({ disc }) => disc);
  const byDisc = discs.every(Boolean) && new Set(discs).size === discs.length;
  if (byDisc) {
    let next = 0;
    for (const sheet of sheets) for (const _ of sheet.files) files[next++]!.disc = sheet.disc;
  } else if (new Set(numbers).size < numbers.length) {
    // Cada CUE empieza en la pista 1: se numeran seguidas.
    let number = 0;
    for (const file of files) file.tracks = file.tracks.map((track) => ({ ...track, number: ++number }));
  }
  const first = (key: 'performer' | 'genre' | 'date') => sheets.find((sheet) => sheet[key])?.[key] ?? '';
  return {
    title: commonTitle(sheets.map(({ title }) => title)),
    performer: first('performer'),
    genre: first('genre'),
    date: first('date'),
    files,
    skipped: sheets.flatMap(({ skipped }) => skipped),
  };
}

/**
 * Compara sin extensión: es habitual que el CUE diga `.wav` y el audio sea `.flac`.
 * Si `FILE` no coincide, vale que el `.cue` se llame igual que el audio.
 * `taken` permite repartir nombres repetidos, como `CD1/01.wav` y `CD2/01.wav`.
 */
export const findCueFile = (sheet: CueSheet, audioName: string, taken: (index: number) => boolean = () => false) => {
  const byName = sheet.files.findIndex(({ name }, index) => stem(name) === stem(audioName) && !taken(index));
  if (byName !== -1) return byName;
  return sheet.files.findIndex(({ cueName }, index) => {
    if (!cueName || taken(index)) return false;
    // `disco.cue` o `disco.flac.cue`.
    return [stem(audioName), audioName.normalize('NFC').toLowerCase()].includes(stem(cueName));
  });
};

export type PlannedTrack = {
  number: number;
  title: string;
  performer: string;
  isrc: string;
  startSample: number;
  endSample: number;
  selected: boolean;
};

/** Pista de un álbum repartido en uno o varios archivos. */
export type AlbumTrack = PlannedTrack & {
  /** Posición dentro de `CueSheet.files`. */
  fileIndex: number;
  disc?: number;
  /** Se mantiene al recalcular los límites. */
  id: string;
};

/** Cada pista va de su INDEX 01 al de la siguiente; la última llega al final del audio. */
export function planTracks({ tracks }: CueFile, sampleRate: number, totalSamples: number): PlannedTrack[] {
  const starts = tracks.map(({ start }) => Math.round((start * sampleRate) / CUE_FRAMES_PER_SECOND));
  const planned = tracks.map(({ start: _, ...track }, index) => {
    const startSample = starts[index]!;
    if (startSample >= totalSamples)
      throw new CueError('CUE_MISMATCH', `La pista ${track.number} empieza después de que acabe el audio.`);
    const endSample = starts[index + 1] ?? totalSamples;
    if (endSample <= startSample)
      throw new CueError('CUE_MISMATCH', `La pista ${tracks[index + 1]!.number} no empieza después de la ${track.number}.`);
    return { ...track, startSample, endSample: Math.min(endSample, totalSamples), selected: true };
  });
  const lead = starts[0]!;
  if (lead > 0)
    planned.unshift({
      number: 0,
      title: tracks[0]!.number > 1 ? `Antes de la pista ${tracks[0]!.number}` : 'Antes de la primera pista',
      performer: '',
      isrc: '',
      startSample: 0,
      endSample: lead,
      selected: lead >= HIDDEN_TRACK_SECONDS * sampleRate,
    });
  return planned;
}

export type Album = Pick<CueSheet, 'title' | 'performer' | 'genre' | 'date' | 'disc'>;

export function trackTags(track: PlannedTrack, album: Album, total: number): TrackTags {
  return {
    title: track.title || undefined,
    artist: track.performer || album.performer || undefined,
    album: album.title || undefined,
    albumArtist: album.performer || undefined,
    genre: album.genre || undefined,
    date: album.date || undefined,
    disc: album.disc,
    trackNumber: track.number,
    tracksTotal: total,
  };
}

export const toSplitTrack = (track: PlannedTrack, fileName: string, tags: TrackTags): SplitTrack => ({
  startSample: track.startSample,
  endSample: track.endSample,
  fileName,
  tags,
});
