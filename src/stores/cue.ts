import { defineStore } from 'pinia';
import { computed, nextTick, reactive, ref, shallowRef, watch } from 'vue';
import {
  CueError,
  detectCueEncoding,
  findCueFile,
  mergeSheets,
  parseCue,
  planTracks,
  toSplitTrack,
  trackTags,
  type Album,
  type AlbumTrack,
  type CueSheet,
} from '../domain/cue';
import { estimateBytes } from '../domain/estimate';
import { albumFolder, trackFileNames } from '../domain/filename';
import type { MediaInfo, SplitJob } from '../domain/types';
import { fileKey, mediaClient } from '../media/client';
import { MediaError } from '../media/errors';
import { useMix } from './mix';
import { usePlayer } from './player';
import { useProject } from './project';

type DirectoryPicker = (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;

/** Audio asignado a un `FILE` del CUE. */
type Source = { file: File; info: MediaInfo };

const MAX_CUE_BYTES = 1_000_000;
const isCue = (file: File) => /\.cue$/i.test(file.name);
/** Lo que suele acompañar a un álbum y no es audio ni video. */
const isExtra = (file: File) =>
  /^(image|text)\//.test(file.type) || /\.(jpe?g|png|gif|webp|bmp|tiff?|pdf|txt|log|nfo|md5|sfv|ffp|m3u8?|accurip)$/i.test(file.name);

const isVideo = (file: File) => file.type.startsWith('video/') || /\.(mkv|mp4|m4v|mov|webm|avi|ts)$/i.test(file.name);

/** Contenido de un `.cue`, para volver a leerlo con otra codificación. */
type RawCue = { name: string; bytes: Uint8Array };

export const useCue = defineStore('cue', () => {
  const project = useProject();
  const player = usePlayer();
  const mix = useMix();

  const raw = shallowRef<RawCue[]>([]);
  const encoding = ref('utf-8');
  const sheet = shallowRef<CueSheet>();
  /** Un hueco por cada archivo del CUE; vacío mientras falte su audio. */
  const sources = shallowRef<(Source | undefined)[]>([]);
  const tracks = ref<AlbumTrack[]>([]);
  /** Audios elegidos junto con el que se abrió, por si el CUE los necesita. */
  const extras = shallowRef<File[]>([]);
  const album = reactive<Album>({ title: '', performer: '', genre: '', date: '' });
  /** CUE abierto antes que su audio. */
  const waiting = shallowRef<{ files: File[]; audioNames: string[] }>();
  /** Pistas que ya existen en la carpeta elegida, a la espera de confirmación. */
  const conflicts = ref<string[]>([]);
  let answerConflict: ((overwrite: boolean) => void) | undefined;

  const selected = computed(() => tracks.value.filter((track) => track.selected));
  const isMultiple = computed(() => (sheet.value?.files.length ?? 0) > 1);
  /** Archivo del CUE que está abierto en el editor. */
  const currentIndex = computed(() => sources.value.findIndex((source) => source && source.file === project.file));
  const missing = computed(() =>
    (sheet.value?.files ?? []).map(({ name }, index) => ({ name, index })).filter(({ index }) => !sources.value[index]),
  );
  const nameMismatch = computed(
    () => !!sheet.value && !isMultiple.value && !!project.file && findCueFile(sheet.value, project.file.name) === -1,
  );
  const canExport = computed(() => project.status === 'idle' && selected.value.length > 0);

  let preparing: AbortController | undefined;

  function clear() {
    preparing?.abort();
    // Durante una exportación aún se usan; se cerrarán al abrir otro archivo.
    if (sources.value.length > 1 && project.status === 'idle') void mediaClient.release();
    raw.value = [];
    sheet.value = undefined;
    tracks.value = [];
    sources.value = [];
  }
  /** Al cambiar entre audios del mismo CUE no hay que empezar de nuevo. */
  let keepSheet = false;
  watch(
    () => project.file,
    () => {
      if (keepSheet) return;
      clear();
      extras.value = [];
    },
    { flush: 'sync' },
  );

  const toError = (cause: unknown, name?: string) => {
    if (cause instanceof CueError) return new MediaError(cause.code, name ? `${name}: ${cause.message}` : cause.message);
    if (cause instanceof MediaError && name && cause.code !== 'CANCELLED')
      return new MediaError(cause.code, cause.message === cause.code ? name : `${name}: ${cause.message}`);
    return cause;
  };

  function attempt(action: () => void) {
    try {
      action();
      return true;
    } catch (cause) {
      clear();
      project.fail(toError(cause));
      return false;
    }
  }

  /** Lee uno o varios CUE del mismo álbum. Sin `label` se detecta la codificación de cada uno. */
  function decode(cues: RawCue[], label?: string) {
    const labels = cues.map(({ bytes }) => label ?? detectCueEncoding(bytes));
    const sheets = cues.map(({ name, bytes }, index) => {
      try {
        return parseCue(new TextDecoder(labels[index]).decode(bytes));
      } catch (cause) {
        throw toError(cause, cues.length > 1 ? name : undefined);
      }
    });
    return {
      sheet: mergeSheets(sheets, cues.map(({ name }) => name)),
      // Un CUE sin acentos parece UTF-8: manda el que sí permite distinguirla.
      encoding: labels.find((name) => name !== 'utf-8') ?? 'utf-8',
    };
  }

  /** Acepta audios, uno o varios `.cue` o todo a la vez. */
  async function openFiles(files: File[]) {
    if (project.status !== 'idle') return;
    const cues = files.filter(isCue);
    const others = files.filter((file) => !isCue(file));
    const useful = others.filter((file) => !isExtra(file));
    // Si no hay nada aprovechable se intenta igual, para explicar el error.
    const media = useful.length > 0 || cues.length > 0 ? useful : others;
    project.error = undefined;
    if (cues.length === 0 && media.some((file) => findMissing(file) !== -1)) return addAudio(media);

    // Los audios que llegan con un video, o cuando ya hay uno abierto, son para él.
    if (cues.length === 0 && !waiting.value) {
      const video = media.find(isVideo);
      const audios = media.filter((file) => !isVideo(file));
      if (video && audios.length > 0) await project.open(video);
      if (audios.length > 0 && project.info?.video) return mix.add(audios);
      if (video && audios.length > 0) return;
    }

    const pending = joinCues(waiting.value?.files ?? [], cues);
    if (media.length > 0) {
      const ordered = pending.length > 0 ? await sortByCue(pending, media) : media;
      waiting.value = undefined;
      await project.open(ordered[0]!);
      extras.value = ordered.slice(1);
    }
    if (pending.length === 0) return;
    if (project.info) await load(pending);
    else if (media.length === 0) await wait(pending);
  }

  /** En orden de nombre, para que «pt.2» vaya después de «pt.1». */
  const joinCues = (known: File[], added: File[]) =>
    [...known.filter(({ name }) => !added.some((file) => file.name === name)), ...added].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true }),
    );

  const findMissing = (file: File) =>
    sheet.value ? findCueFile(sheet.value, file.name, (index) => !!sources.value[index]) : -1;

  /** El primero que nombre el CUE se abre en el editor. */
  async function sortByCue(cues: File[], media: File[]) {
    try {
      const { sheet: parsed } = decode(await read(cues));
      const position = ({ name }: File) => {
        const index = findCueFile(parsed, name);
        return index === -1 ? Infinity : index;
      };
      return media.toSorted((a, b) => Math.sign(position(a) - position(b)) || 0);
    } catch {
      // El error se muestra después, al cargar el CUE.
      return media;
    }
  }

  const read = (files: File[]) =>
    Promise.all(
      files.map(async (file): Promise<RawCue> => {
        if (file.size > MAX_CUE_BYTES)
          throw new CueError('INVALID_CUE', `${file.name}: es demasiado grande para ser un CUE.`);
        return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
      }),
    );

  async function wait(files: File[]) {
    try {
      const { sheet: parsed } = decode(await read(files));
      waiting.value = { files, audioNames: parsed.files.map(({ name }) => name) };
    } catch (cause) {
      project.fail(toError(cause));
    }
  }

  async function load(files: File[]) {
    if (!project.info?.audio) return project.fail(new MediaError('NO_AUDIO_TRACK'));
    try {
      const cues = await read(files);
      const decoded = decode(cues);
      raw.value = cues;
      sheet.value = decoded.sheet;
      encoding.value = decoded.encoding;
      copyAlbum(decoded.sheet);
      sources.value = decoded.sheet.files.map(() => undefined);
      tracks.value = [];
      const match = findCueFile(decoded.sheet, project.file!.name);
      if (match !== -1 || decoded.sheet.files.length === 1) place(Math.max(0, match), openedSource());
    } catch (cause) {
      clear();
      return project.fail(toError(cause));
    }
    if (isMultiple.value && extras.value.length > 0) await addAudio(extras.value);
  }

  const copyAlbum = ({ title, performer, genre, date, disc }: CueSheet) =>
    Object.assign(album, { title, performer, genre, date, disc });

  const openedSource = (): Source => ({ file: project.file!, info: project.info! });

  const planFile = (index: number, { info }: Source) => {
    if (!info.audio) throw new MediaError('NO_AUDIO_TRACK');
    if (!info.audio.canDecode) throw new MediaError('UNSUPPORTED_CODEC', info.audio.codec ?? '');
    const { sampleRate } = info.audio;
    return planTracks(sheet.value!.files[index]!, sampleRate, Math.round(info.duration * sampleRate));
  };

  /** Recalcula las pistas de los audios disponibles, en el orden del CUE. */
  function plan(keepEdits = true) {
    const previous = new Map(keepEdits ? tracks.value.map((track) => [track.id, track]) : []);
    tracks.value = sources.value.flatMap((source, fileIndex) =>
      source
        ? planFile(fileIndex, source).map((track, position) => {
            const id = `${fileIndex}-${position}`;
            const { title, performer, selected } = previous.get(id) ?? track;
            const { disc } = sheet.value!.files[fileIndex]!;
            return { ...track, title, performer, selected, fileIndex, disc, id };
          })
        : [],
    );
  }

  /** Falla sin cambiar nada si las pistas no caben en ese audio. */
  function place(index: number, source: Source) {
    planFile(index, source);
    sources.value = sources.value.with(index, source);
    plan();
  }

  const dsdRate = () => (project.info?.dsd ? project.info.audio?.sampleRate : undefined);

  /** Reparte los audios por nombre. Con `index` se asigna uno a mano, se llame como se llame. */
  async function addAudio(files: File[], index?: number) {
    const target = sheet.value;
    if (!target || project.status !== 'idle') return;
    await project.run('opening', async (signal) => {
      const unknown: string[] = [];
      for (const file of files) {
        const position = index ?? findMissing(file);
        if (position === -1) {
          unknown.push(file.name);
          continue;
        }
        try {
          const { info } = await mediaClient.inspect(file, dsdRate(), { onProgress: project.onProgress, signal });
          if (sheet.value !== target) return;
          place(position, { file, info });
        } catch (cause) {
          signal.throwIfAborted();
          project.fail(toError(cause, file.name));
        }
      }
      if (unknown.length > 0 && !project.error)
        project.fail(new MediaError('CUE_MISMATCH', `El CUE no nombra ${unknown.join(', ')}. Elígelo junto al archivo que le corresponde.`));
    });
    void prepareOthers();
  }

  /** Convierte los demás audios en segundo plano: así cambiar de uno a otro es inmediato. */
  async function prepareOthers() {
    preparing?.abort();
    preparing = new AbortController();
    const { signal } = preparing;
    for (const [index, source] of sources.value.entries()) {
      if (!source || index === currentIndex.value) continue;
      // Si falla, el error se mostrará cuando se necesite ese audio.
      await mediaClient.prepare(source.file, source.info.audio!.sampleRate, { signal }).catch(() => {});
      if (signal.aborted) return;
    }
  }

  /** Abre otro audio del CUE, o el mismo a otra frecuencia, sin perder los títulos editados. */
  async function reopen(index: number, file: File, sampleRate?: number) {
    keepSheet = true;
    try {
      if (!(await project.swap(file, sampleRate))) return false;
    } finally {
      keepSheet = false;
    }
    if (index !== -1) attempt(() => place(index, openedSource()));
    return true;
  }

  async function convertDsd(sampleRate: number) {
    const { file, start, end } = project;
    if (!file || project.status !== 'idle') return;
    if (!(await reopen(currentIndex.value, file, sampleRate))) return;
    project.setStart(start);
    project.setEnd(end);
    // Los demás DSD del álbum pasan a la misma frecuencia.
    for (const [index, source] of sources.value.entries())
      if (source?.info.dsd && index !== currentIndex.value) await addAudio([source.file], index);
  }

  /** Indica a mano qué archivo del CUE es el audio abierto. */
  function chooseFile(index: number) {
    project.error = undefined;
    try {
      place(index, openedSource());
    } catch (cause) {
      project.fail(toError(cause, project.file?.name));
    }
  }

  function setEncoding(label: string) {
    if (raw.value.length === 0) return;
    attempt(() => {
      const { sheet: parsed } = decode(raw.value, label);
      encoding.value = label;
      sheet.value = parsed;
      copyAlbum(parsed);
      // Con otra codificación los títulos cambian, pero los archivos son los mismos.
      if (parsed.files.length !== sources.value.length) throw new CueError('INVALID_CUE', 'No se lee bien con esa codificación.');
      plan(false);
    });
  }

  /** Lleva el corte a la pista y la reproduce; si está en otro audio, antes lo abre. */
  async function listen({ fileIndex, startSample, endSample }: AlbumTrack) {
    if (project.status !== 'idle') return;
    const { file, info } = sources.value[fileIndex]!;
    const { sampleRate } = info.audio!;
    if (player.playing) player.toggle();
    if (fileIndex !== currentIndex.value) {
      if (!(await reopen(fileIndex, file, sampleRate))) return;
      await nextTick();
    }
    project.start = startSample / sampleRate;
    project.end = Math.min(endSample / sampleRate, project.info!.duration);
    player.seek(project.start);
    player.toggle();
  }

  function createJob(format: SplitJob['format']): SplitJob {
    const chosen = selected.value;
    const names = trackFileNames(chosen, format);
    /** Total de pistas del álbum, o del disco si se numeran por disco. */
    const total = (disc?: number) =>
      sheet.value!.files.reduce((sum, file) => sum + (file.disc === disc ? file.tracks.length : 0), 0);
    const planned = chosen.map((track, index) => ({
      fileIndex: track.fileIndex,
      track: toSplitTrack(track, names[index]!, trackTags(track, { ...album, disc: track.disc ?? album.disc }, total(track.disc))),
    }));
    return {
      kind: 'split',
      format,
      folder: albumFolder(album.performer, album.title, project.file!.name.replace(/\.[^.]+$/, '')),
      parts: sources.value.flatMap((source, index) => {
        const own = planned.filter(({ fileIndex }) => fileIndex === index).map(({ track }) => track);
        if (!source || own.length === 0) return [];
        return [{ file: source.file, key: fileKey(source.file), sampleRate: source.info.audio!.sampleRate, tracks: own }];
      }),
    };
  }

  async function checkSpace({ format, bitrate }: SplitJob) {
    const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
    const needed = selected.value.reduce((sum, { fileIndex, startSample, endSample }) => {
      const audio = sources.value[fileIndex]!.info.audio!;
      const end = (endSample - startSample) / audio.sampleRate;
      return sum + estimateBytes({ kind: 'audio', trim: { start: 0, end }, format, bitrate }, audio);
    }, 0);
    if (needed > quota - usage) throw new MediaError('DISK_FULL');
  }

  async function findExisting(folder: FileSystemDirectoryHandle, job: SplitJob) {
    const wanted = new Set(job.parts.flatMap(({ tracks }) => tracks.map(({ fileName }) => fileName)));
    const existing: string[] = [];
    for await (const name of folder.keys()) if (wanted.has(name)) existing.push(name);
    return existing.sort();
  }

  async function confirmOverwrite(names: string[]) {
    conflicts.value = names;
    const overwrite = await new Promise<boolean>((resolve) => (answerConflict = resolve));
    conflicts.value = [];
    return overwrite;
  }
  const answer = (overwrite: boolean) => answerConflict?.(overwrite);

  async function exportTracks() {
    if (!canExport.value || project.output === 'mp4') return;
    const job = createJob(project.output);
    let folder: FileSystemDirectoryHandle | undefined;

    // Debe llamarse antes que cualquier otro `await`: exige un clic reciente.
    const picker = (window as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
    if (picker) {
      try {
        const root = await picker({ mode: 'readwrite' });
        folder = await root.getDirectoryHandle(job.folder, { create: true });
        const existing = await findExisting(folder, job);
        if (existing.length > 0 && !(await confirmOverwrite(existing))) return;
      } catch (cause) {
        if (!(cause instanceof DOMException && cause.name === 'AbortError')) project.fail(cause);
        return;
      }
    }

    const count = selected.value.length;
    await project.run('exporting', async (signal) => {
      if (!folder) await checkSpace(job);
      const { blob } = await mediaClient.split(job, folder, { onProgress: project.onProgress, signal });
      project.result = blob
        ? { name: `${job.folder}.zip`, url: URL.createObjectURL(blob) }
        : { name: `${count} pistas en la carpeta ${job.folder}` };
    });
  }

  return {
    sheet, encoding, sources, tracks, album, waiting, extras, conflicts, selected, missing, currentIndex, isMultiple,
    nameMismatch, canExport, openFiles, addAudio, setEncoding, chooseFile, convertDsd, listen, exportTracks, answer, clear,
  };
});
