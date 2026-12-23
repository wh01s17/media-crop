import { defineStore } from 'pinia';
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import {
  CueError,
  detectCueEncoding,
  findCueFile,
  parseCue,
  planTracks,
  toSplitTrack,
  trackTags,
  type Album,
  type CueSheet,
  type PlannedTrack,
} from '../domain/cue';
import { estimateBytes } from '../domain/estimate';
import { albumFolder, trackFileNames } from '../domain/filename';
import type { SplitJob } from '../domain/types';
import { mediaClient } from '../media/client';
import { MediaError } from '../media/errors';
import { usePlayer } from './player';
import { useProject } from './project';

type DirectoryPicker = (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;

const MAX_CUE_BYTES = 1_000_000;
const isCue = (file: File) => /\.cue$/i.test(file.name);

export const useCue = defineStore('cue', () => {
  const project = useProject();
  const player = usePlayer();

  const bytes = shallowRef<Uint8Array>();
  const encoding = ref('utf-8');
  const sheet = shallowRef<CueSheet>();
  const fileIndex = ref(-1);
  const tracks = ref<PlannedTrack[]>([]);
  const album = reactive<Album>({ title: '', performer: '', genre: '', date: '' });
  /** CUE abierto antes que su audio. */
  const waiting = shallowRef<{ file: File; audioName: string }>();
  /** Pistas que ya existen en la carpeta elegida, a la espera de confirmación. */
  const conflicts = ref<string[]>([]);
  let answerConflict: ((overwrite: boolean) => void) | undefined;

  const selected = computed(() => tracks.value.filter((track) => track.selected));
  const nameMismatch = computed(
    () => !!sheet.value && !!project.file && findCueFile(sheet.value, project.file.name) === -1,
  );
  const canExport = computed(() => project.status === 'idle' && selected.value.length > 0);

  function clear() {
    bytes.value = undefined;
    sheet.value = undefined;
    tracks.value = [];
    fileIndex.value = -1;
  }
  watch(() => project.file, clear, { flush: 'sync' });

  function attempt(action: () => void) {
    try {
      action();
      return true;
    } catch (cause) {
      clear();
      project.fail(cause instanceof CueError ? new MediaError(cause.code, cause.message) : cause);
      return false;
    }
  }

  const decode = (data: Uint8Array, label: string) => parseCue(new TextDecoder(label).decode(data));

  /** Acepta un audio, un `.cue` o ambos a la vez. */
  async function openFiles(files: File[]) {
    if (project.status !== 'idle') return;
    const cue = files.find(isCue) ?? waiting.value?.file;
    const media = files.find((file) => !isCue(file));
    project.error = undefined;
    if (media) {
      waiting.value = undefined;
      await project.open(media);
    }
    if (!cue) return;
    if (project.info) await load(cue);
    else if (!media) await wait(cue);
  }

  async function read(file: File) {
    if (file.size > MAX_CUE_BYTES) throw new CueError('INVALID_CUE', 'El archivo es demasiado grande para ser un CUE.');
    return new Uint8Array(await file.arrayBuffer());
  }

  async function wait(file: File) {
    try {
      const data = await read(file);
      const { files } = decode(data, detectCueEncoding(data));
      waiting.value = { file, audioName: files[0]!.name };
    } catch (cause) {
      attempt(() => {
        throw cause;
      });
    }
  }

  async function load(file: File) {
    if (!project.info?.audio) return project.fail(new MediaError('NO_AUDIO_TRACK'));
    let data: Uint8Array;
    try {
      data = await read(file);
    } catch (cause) {
      return void attempt(() => {
        throw cause;
      });
    }
    attempt(() => {
      encoding.value = detectCueEncoding(data);
      const parsed = decode(data, encoding.value);
      bytes.value = data;
      sheet.value = parsed;
      copyAlbum(parsed);
      const match = findCueFile(parsed, project.file!.name);
      fileIndex.value = match === -1 && parsed.files.length === 1 ? 0 : match;
      plan();
    });
  }

  const copyAlbum = ({ title, performer, genre, date, disc }: CueSheet) =>
    Object.assign(album, { title, performer, genre, date, disc });

  function plan() {
    const file = sheet.value?.files[fileIndex.value];
    const { info } = project;
    if (!file || !info?.audio) return void (tracks.value = []);
    const { sampleRate } = info.audio;
    tracks.value = planTracks(file, sampleRate, Math.round(info.duration * sampleRate));
  }

  /** Vuelve a convertir un DSD a otra frecuencia sin perder el corte, el CUE ni los títulos editados. */
  async function convertDsd(sampleRate: number) {
    const { file, start, end, output } = project;
    if (!file || project.status !== 'idle') return;
    const saved = { bytes: bytes.value, sheet: sheet.value, fileIndex: fileIndex.value, tracks: tracks.value };
    await project.open(file, sampleRate);
    if (!project.info) return;
    project.setStart(start);
    project.setEnd(end);
    project.output = output;
    if (!saved.sheet) return;
    bytes.value = saved.bytes;
    sheet.value = saved.sheet;
    fileIndex.value = saved.fileIndex;
    attempt(plan);
    tracks.value.forEach((track, index) => {
      const previous = saved.tracks[index];
      if (!previous) return;
      const { title, performer, selected } = previous;
      Object.assign(track, { title, performer, selected });
    });
  }

  function chooseFile(index: number) {
    fileIndex.value = index;
    attempt(plan);
  }

  function setEncoding(label: string) {
    const data = bytes.value;
    if (!data) return;
    attempt(() => {
      const parsed = decode(data, label);
      encoding.value = label;
      sheet.value = parsed;
      copyAlbum(parsed);
      plan();
    });
  }

  /** Lleva el corte a la pista y la reproduce. */
  function listen(track: PlannedTrack) {
    const { sampleRate } = project.info!.audio!;
    if (player.playing) player.toggle();
    project.start = track.startSample / sampleRate;
    project.end = Math.min(track.endSample / sampleRate, project.info!.duration);
    player.seek(project.start);
    player.toggle();
  }

  function createJob(format: SplitJob['format']): SplitJob {
    const chosen = selected.value;
    const names = trackFileNames(chosen, format);
    const total = tracks.value.filter(({ number }) => number > 0).length;
    return {
      kind: 'split',
      format,
      folder: albumFolder(album.performer, album.title, project.file!.name.replace(/\.[^.]+$/, '')),
      tracks: chosen.map((track, index) => toSplitTrack(track, names[index]!, trackTags(track, { ...album }, total))),
    };
  }

  async function checkSpace({ format, bitrate }: SplitJob) {
    const audio = project.info!.audio!;
    const seconds = selected.value.reduce((sum, t) => sum + t.endSample - t.startSample, 0) / audio.sampleRate;
    const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
    const needed = estimateBytes({ kind: 'audio', trim: { start: 0, end: seconds }, format, bitrate }, audio);
    if (needed > quota - usage) throw new MediaError('DISK_FULL');
  }

  async function findExisting(folder: FileSystemDirectoryHandle, job: SplitJob) {
    const wanted = new Set(job.tracks.map(({ fileName }) => fileName));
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

    await project.run('exporting', async (signal) => {
      if (!folder) await checkSpace(job);
      const { blob } = await mediaClient.split(job, folder, { onProgress: project.onProgress, signal });
      project.result = blob
        ? { name: `${job.folder}.zip`, url: URL.createObjectURL(blob) }
        : { name: `${job.tracks.length} pistas en la carpeta ${job.folder}` };
    });
  }

  return {
    sheet, encoding, fileIndex, tracks, album, waiting, conflicts, selected, nameMismatch, canExport,
    openFiles, setEncoding, chooseFile, convertDsd, listen, exportTracks, answer, clear,
  };
});
