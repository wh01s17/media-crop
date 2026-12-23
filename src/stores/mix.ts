import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { isUntouched, toMixLane, type Lane } from '../domain/mix';
import type { AudioMix } from '../domain/types';
import type { PeaksChunk } from '../media/protocol';
import { fileKey, mediaClient } from '../media/client';
import { MediaError } from '../media/errors';
import { useProject } from './project';

const languageNames = new Intl.DisplayNames('es', { type: 'language', fallback: 'none' });

function languageName(code: string) {
  try {
    return code && code !== 'und' ? (languageNames.of(code) ?? '') : '';
  } catch {
    return '';
  }
}

/** Audios que acompañan al video: sus propias pistas y los archivos añadidos. */
export const useMix = defineStore('mix', () => {
  const project = useProject();
  const lanes = ref<Lane[]>([]);
  const separate = ref(false);
  let nextId = 1;
  const drawing = new Map<number, AbortController>();

  const active = computed(() => lanes.value.filter(({ enabled }) => enabled));

  /** Calcula la onda de un audio y la va mostrando. */
  async function loadPeaks(id: number, source: { file?: File; track?: number }) {
    if (drawing.has(id)) return;
    const controller = new AbortController();
    drawing.set(id, controller);
    const onPeaks = ({ total, offset, data }: PeaksChunk) => {
      const lane = lanes.value.find((other) => other.id === id);
      if (!lane) return;
      lane.peaks ??= { data: new Float32Array(total * 2), ready: 0, total };
      lane.peaks.data.set(data, offset * 2);
      lane.peaks.ready = offset + data.length / 2;
    };
    try {
      await mediaClient.peaks(onPeaks, controller.signal, source);
    } catch (cause) {
      if (!controller.signal.aborted) project.fail(cause);
    }
  }

  function reset() {
    drawing.forEach((controller) => controller.abort());
    drawing.clear();
    for (const { previewUrl } of lanes.value) if (previewUrl) URL.revokeObjectURL(previewUrl);
    const tracks = project.info?.audioTracks ?? [];
    lanes.value = tracks.map(({ number, name, language, primary }) => ({
      id: nextId++,
      name: name || languageName(language) || (tracks.length > 1 ? `Pista ${number} del video` : 'Audio del video'),
      track: number,
      language,
      enabled: primary,
      volume: 1,
      at: 0,
      from: 0,
      to: project.info!.duration,
      duration: project.info!.duration,
      canPreview: primary,
    }));
    separate.value = false;
  }
  watch(() => project.info, reset, { flush: 'sync' });
  // La onda de las pistas secundarias del video se calcula solo si se usan.
  watch(active, (current) => {
    for (const { id, file, canPreview, track } of current) if (!file && !canPreview) void loadPeaks(id, { track });
  });

  async function add(files: File[]) {
    if (!project.info?.video || files.length === 0) return;
    await project.run('opening', async (signal) => {
      for (const file of files) {
        try {
          const { info, preview } = await mediaClient.prepare(file, undefined, { onProgress: project.onProgress, signal });
          if (!info.audio) throw new MediaError('NO_AUDIO_TRACK');
          if (!info.audio.canDecode) throw new MediaError('UNSUPPORTED_CODEC');
          const id = nextId++;
          const at = project.start;
          lanes.value.push({
            id,
            name: file.name,
            file,
            track: 1,
            enabled: true,
            volume: 1,
            at,
            from: 0,
            // Hasta donde llega el video; después se puede elegir otra parte.
            to: Math.min(info.duration, project.info!.duration - at),
            duration: info.duration,
            previewUrl: URL.createObjectURL(preview ?? file),
            canPreview: true,
          });
          project.output = 'mp4';
          void loadPeaks(id, { file });
        } catch (cause) {
          signal.throwIfAborted();
          const { code, message } = cause instanceof MediaError ? cause : new MediaError('UNKNOWN', String(cause));
          project.fail(new MediaError(code, message === code ? file.name : `${file.name}: ${message}`));
        }
      }
    });
  }

  function remove(id: number) {
    drawing.get(id)?.abort();
    drawing.delete(id);
    const lane = lanes.value.find((other) => other.id === id);
    if (lane?.previewUrl) URL.revokeObjectURL(lane.previewUrl);
    lanes.value = lanes.value.filter((other) => other.id !== id);
  }

  /** Sin valor si basta con el audio original. */
  function createMix(): AudioMix | undefined {
    if (isUntouched(lanes.value)) return undefined;
    return {
      lanes: active.value.map((lane) => toMixLane(lane, project.trim, lane.file && fileKey(lane.file))),
      separate: separate.value && active.value.length > 1,
    };
  }

  return { lanes, separate, active, add, remove, createMix };
});
