import { defineStore } from 'pinia';
import { computed, ref, shallowRef, triggerRef } from 'vue';
import { centeredCrop, cropOutput, cropToPixels, fitSize, normalizedRatio, videoBitrate } from '../domain/crop';
import { estimateBytes, MEMORY_LIMIT_BYTES } from '../domain/estimate';
import { PRESETS, presetRatio, presetSize } from '../domain/presets';
import { isValidTrim } from '../domain/trim';
import type { AudioFormat, AudioMix, CropRect, ExportJob, MediaInfo, Size } from '../domain/types';
import { mediaClient as client } from '../media/client';
import { MediaError, type ErrorCode } from '../media/errors';
import type { Destination, OpenResult, PeaksChunk } from '../media/protocol';

export type OutputKind = 'mp4' | AudioFormat;
export type Peaks = { data: Float32Array; ready: number; total: number };

type SavePicker = (options: { suggestedName: string }) => Promise<FileSystemFileHandle>;

const FULL: CropRect = { x: 0, y: 0, width: 1, height: 1 };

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
  const preset = shallowRef(PRESETS[0]!);
  const crop = shallowRef<CropRect>(FULL);
  /** Preferencia por el video entero con fondo difuminado, en vez de recortar. */
  const fit = ref(false);
  let controller: AbortController | undefined;
  let peaksController: AbortController | undefined;
  /** Ondas ya calculadas de los audios del álbum abierto. */
  const knownPeaks = new Map<File, { sampleRate?: number; peaks: Peaks }>();

  const trim = computed(() => ({ start: start.value, end: end.value }));
  const validTrim = computed(() => !!info.value && isValidTrim(trim.value, info.value.duration));
  const canExport = computed(() => status.value === 'idle' && validTrim.value);

  /** Proporción del marco en coordenadas normalizadas; sin valor, es libre. */
  const cropRatio = computed(() => {
    const target = presetRatio(preset.value);
    return info.value?.video && target && normalizedRatio(info.value.video, target);
  });
  /** En proporción libre no hay formato que rellenar: siempre se recorta. */
  const fitted = computed(() => fit.value && !!presetRatio(preset.value));
  const videoOutput = computed((): { crop?: CropRect; size: Size } | undefined => {
    const source = info.value?.video;
    if (!source) return undefined;
    const size = presetSize(preset.value);
    if (fitted.value) return { size: size ?? fitSize(source, presetRatio(preset.value)!) };
    return cropOutput(crop.value, source, size);
  });
  /** Píxeles de la imagen usada, si son menos que los que ocupa en el video exportado. */
  const enlarged = computed(() => {
    if (!info.value?.video || !videoOutput.value) return undefined;
    const { size } = videoOutput.value;
    if (fitted.value) {
      const { width, height } = info.value.video;
      return Math.min(size.width / width, size.height / height) > 1.001 ? { width, height } : undefined;
    }
    const pixels = cropToPixels(crop.value, info.value.video);
    return pixels.width < size.width - 1 ? pixels : undefined;
  });

  /** Coloca el mayor marco centrado con la proporción del formato. */
  function setPreset(id: string) {
    preset.value = PRESETS.find((option) => option.id === id) ?? PRESETS[0]!;
    const target = presetRatio(preset.value);
    crop.value = info.value?.video && target ? centeredCrop(info.value.video, target) : FULL;
  }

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
    knownPeaks.clear();
    clearResult();
  }

  async function open(selected: File) {
    if (status.value !== 'idle') return;
    close();
    file.value = selected;
    await run('opening', async (signal) => {
      const opened = await client.open(selected, {}, { onProgress, signal });
      show(selected, opened);
      output.value = defaultOutput(opened.info);
    });
  }

  /**
   * Cambia a otro audio del mismo álbum, o al mismo a otra frecuencia. Hasta que está listo
   * sigue el anterior, que se conserva si falla. Devuelve si se ha cambiado.
   */
  async function swap(selected: File, sampleRate?: number) {
    if (status.value !== 'idle') return false;
    let changed = false;
    await run('opening', async (signal) => {
      show(selected, await client.open(selected, { sampleRate, keep: true }, { onProgress, signal }));
      changed = true;
    });
    return changed;
  }

  function show(selected: File, opened: OpenResult) {
    peaksController?.abort();
    if (previewUrl.value) URL.revokeObjectURL(previewUrl.value);
    file.value = selected;
    info.value = opened.info;
    previewUrl.value = URL.createObjectURL(opened.preview ?? selected);
    start.value = 0;
    end.value = opened.info.duration;
    setPreset(preset.value.id);
    const known = knownPeaks.get(selected);
    peaks.value = known && known.sampleRate === opened.info.audio?.sampleRate ? known.peaks : undefined;
    if (opened.info.audio?.canDecode && !peaks.value) void loadPeaks(selected, opened.info.audio.sampleRate);
  }

  async function loadPeaks(source: File, sampleRate: number) {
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
      if (!signal.aborted && peaks.value) knownPeaks.set(source, { sampleRate, peaks: peaks.value });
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

  function createJob(mix?: AudioMix): ExportJob {
    if (output.value !== 'mp4' || !videoOutput.value) return { kind: 'audio', trim: trim.value, format: output.value as AudioFormat };
    return {
      kind: 'video',
      trim: trim.value,
      ...videoOutput.value,
      videoBitrate: videoBitrate(videoOutput.value.size),
      audioBitrate: 128_000,
      mix,
    };
  }

  async function exportFile(mix?: AudioMix) {
    const media = info.value;
    const source = file.value;
    if (!media || !source || !canExport.value) return;
    const job = createJob(mix);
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
    file, info, previewUrl, peaks, status, progress, progressTrack, error, result, start, end, trim, output, preset, crop, fit, fitted, cropRatio, videoOutput, enlarged, validTrim, canExport,
    open, swap, close, setPreset, setStart, setEnd, createJob, exportFile, cancel, run, fail, onProgress,
  };
});
