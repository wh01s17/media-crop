import { defineStore } from 'pinia';
import { computed, ref, shallowRef, triggerRef } from 'vue';
import { centeredCrop } from '../domain/crop';
import { estimateBytes, MEMORY_LIMIT_BYTES } from '../domain/estimate';
import { isValidTrim } from '../domain/trim';
import type { AudioFormat, ExportJob, MediaInfo } from '../domain/types';
import { mediaClient as client } from '../media/client';
import { MediaError, type ErrorCode } from '../media/errors';
import type { Destination, PeaksChunk } from '../media/protocol';

export type OutputKind = 'mp4' | AudioFormat;
export type Peaks = { data: Float32Array; ready: number; total: number };

type SavePicker = (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;

const STORY = { width: 1080, height: 1920 };

const defaultOutput = ({ video, audio, container, dsd }: MediaInfo): OutputKind => {
  if (video) return 'mp4';
  if (dsd) return 'flac';
  if (container === 'WavPack') return 'wv';
  if (audio?.codec === 'flac') return 'flac';
  if (audio?.codec === 'mp3') return 'mp3';
  return audio?.lossless ? 'wav' : 'm4a';
};

export const useProject = defineStore('project', () => {
  const file = shallowRef<File>();
  const info = shallowRef<MediaInfo>();
  const previewUrl = ref<string>();
  const peaks = shallowRef<Peaks>();
  const status = ref<'idle' | 'opening' | 'exporting'>('idle');
  const progress = ref(0);
  /** Pista en curso al dividir por CUE. */
  const progressTrack = ref<number>();
  const error = ref<{ code: ErrorCode; detail: string }>();
  const result = shallowRef<{ name: string; url?: string }>();
  const start = ref(0);
  const end = ref(0);
  const output = ref<OutputKind>('mp4');
  let controller: AbortController | undefined;
  let peaksController: AbortController | undefined;

  const trim = computed(() => ({ start: start.value, end: end.value }));
  const validTrim = computed(() => !!info.value && isValidTrim(trim.value, info.value.duration));
  const canExport = computed(() => status.value === 'idle' && validTrim.value);

  function clearResult() {
    if (result.value?.url) URL.revokeObjectURL(result.value.url);
    result.value = undefined;
    error.value = undefined;
  }

  function fail(cause: unknown) {
    const failure = cause instanceof MediaError ? cause : new MediaError('UNKNOWN', String(cause));
    if (failure.code !== 'CANCELLED') error.value = { code: failure.code, detail: failure.message };
  }

  async function run(state: 'opening' | 'exporting', task: (signal: AbortSignal) => Promise<void>) {
    clearResult();
    status.value = state;
    progress.value = 0;
    progressTrack.value = undefined;
    controller = new AbortController();
    try {
      await task(controller.signal);
    } catch (cause) {
      fail(cause);
    } finally {
      status.value = 'idle';
    }
  }

  const onProgress = (ratio: number, track?: number) => {
    progress.value = ratio;
    progressTrack.value = track;
  };

  function close() {
    peaksController?.abort();
    if (previewUrl.value) URL.revokeObjectURL(previewUrl.value);
    previewUrl.value = undefined;
    info.value = undefined;
    peaks.value = undefined;
    file.value = undefined;
    clearResult();
  }

  async function open(selected: File, sampleRate?: number) {
    if (status.value !== 'idle') return;
    close();
    file.value = selected;
    await run('opening', async (signal) => {
      const opened = await client.open(selected, sampleRate, { onProgress, signal });
      info.value = opened.info;
      previewUrl.value = URL.createObjectURL(opened.preview ?? selected);
      start.value = 0;
      end.value = opened.info.duration;
      output.value = defaultOutput(opened.info);
    });
    if (info.value?.audio?.canDecode) void loadPeaks();
  }

  async function loadPeaks() {
    peaksController = new AbortController();
    const { signal } = peaksController;
    const onPeaks = ({ total, offset, data }: PeaksChunk) => {
      if (signal.aborted) return;
      peaks.value ??= { data: new Float32Array(total * 2), ready: 0, total };
      peaks.value.data.set(data, offset * 2);
      peaks.value.ready = offset + data.length / 2;
      triggerRef(peaks);
    };
    try {
      await client.peaks(onPeaks, signal);
    } catch (cause) {
      if (!signal.aborted) fail(cause);
    }
  }

  function setStart(value: number) {
    start.value = Math.max(0, value);
  }

  function setEnd(value: number) {
    end.value = Math.min(info.value?.duration ?? 0, value);
  }

  function createJob(media: MediaInfo): ExportJob {
    if (output.value !== 'mp4') return { kind: 'audio', trim: trim.value, format: output.value };
    return {
      kind: 'video',
      trim: trim.value,
      crop: media.video ? centeredCrop(media.video, STORY) : { x: 0, y: 0, width: 1, height: 1 },
      size: STORY,
      videoBitrate: 8_000_000,
      audioBitrate: 128_000,
    };
  }

  async function exportFile() {
    const media = info.value;
    const source = file.value;
    if (!media || !source || !canExport.value) return;
    const job = createJob(media);
    const suggestedName = `${source.name.replace(/\.[^.]+$/, '')}-recorte.${output.value}`;
    let destination: Destination = { type: estimateBytes(job, media.audio) < MEMORY_LIMIT_BYTES ? 'memory' : 'opfs' };
    let name = suggestedName;

    // Debe llamarse antes que cualquier otro `await`: exige un clic reciente.
    const picker = (window as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
    if (picker) {
      try {
        const handle = await picker({ suggestedName });
        destination = { type: 'file', handle };
        name = handle.name;
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'AbortError') return;
        // Si el navegador no permite elegir archivo, se ofrece la descarga.
      }
    }

    await run('exporting', async (signal) => {
      const { blob } = await client.export(job, destination, { onProgress, signal });
      result.value = { name, url: blob && URL.createObjectURL(blob) };
    });
  }

  const cancel = () => controller?.abort();

  return {
    file, info, previewUrl, peaks, status, progress, progressTrack, error, result, start, end, output, validTrim, canExport,
    open, close, setStart, setEnd, exportFile, cancel, run, fail, onProgress,
  };
});
