import { defineStore } from 'pinia';
import { computed, ref, shallowRef } from 'vue';
import { centeredCrop } from '../domain/crop';
import { estimateBytes, MEMORY_LIMIT_BYTES } from '../domain/estimate';
import { isValidTrim } from '../domain/trim';
import type { AudioFormat, ExportJob, MediaInfo } from '../domain/types';
import { MediaClient } from '../media/client';
import { MediaError, type ErrorCode } from '../media/errors';

export type OutputKind = 'mp4' | AudioFormat;

const STORY = { width: 1080, height: 1920 };

const defaultOutput = ({ video, audio, container }: MediaInfo): OutputKind => {
  if (video) return 'mp4';
  if (container === 'WavPack') return 'wv';
  if (audio?.codec === 'flac') return 'flac';
  if (audio?.codec === 'mp3') return 'mp3';
  return audio?.lossless ? 'wav' : 'm4a';
};

export const useProject = defineStore('project', () => {
  const client = new MediaClient();
  const file = shallowRef<File>();
  const info = shallowRef<MediaInfo>();
  const status = ref<'idle' | 'opening' | 'exporting'>('idle');
  const progress = ref(0);
  const error = ref<{ code: ErrorCode; detail: string }>();
  const result = shallowRef<{ url: string; name: string }>();
  const start = ref(0);
  const end = ref(0);
  const output = ref<OutputKind>('mp4');
  let controller: AbortController | undefined;

  const canExport = computed(
    () =>
      status.value === 'idle' &&
      !!info.value &&
      isValidTrim({ start: start.value, end: end.value }, info.value.duration),
  );

  function clearResult() {
    if (result.value) URL.revokeObjectURL(result.value.url);
    result.value = undefined;
    error.value = undefined;
  }

  async function run(state: 'opening' | 'exporting', task: (signal: AbortSignal) => Promise<void>) {
    clearResult();
    status.value = state;
    progress.value = 0;
    controller = new AbortController();
    try {
      await task(controller.signal);
    } catch (cause) {
      const failure = cause instanceof MediaError ? cause : new MediaError('UNKNOWN', String(cause));
      if (failure.code !== 'CANCELLED') error.value = { code: failure.code, detail: failure.message };
    } finally {
      status.value = 'idle';
    }
  }

  const onProgress = (ratio: number) => (progress.value = ratio);

  function open(selected: File) {
    file.value = selected;
    info.value = undefined;
    return run('opening', async (signal) => {
      const opened = await client.open(selected, { onProgress, signal });
      info.value = opened.info;
      start.value = 0;
      end.value = opened.info.duration;
      output.value = defaultOutput(opened.info);
    });
  }

  function createJob(media: MediaInfo): ExportJob {
    const trim = { start: start.value, end: Math.min(end.value, media.duration) };
    if (output.value !== 'mp4') return { kind: 'audio', trim, format: output.value };
    return {
      kind: 'video',
      trim,
      crop: media.video ? centeredCrop(media.video, STORY) : { x: 0, y: 0, width: 1, height: 1 },
      size: STORY,
      videoBitrate: 8_000_000,
      audioBitrate: 128_000,
    };
  }

  function exportFile() {
    const media = info.value;
    const source = file.value;
    if (!media || !source) return;
    return run('exporting', async (signal) => {
      const job = createJob(media);
      const type = estimateBytes(job, media.audio) < MEMORY_LIMIT_BYTES ? 'memory' : 'opfs';
      const { blob } = await client.export(job, { type }, { onProgress, signal });
      if (!blob) return;
      const name = `${source.name.replace(/\.[^.]+$/, '')}-recorte.${output.value}`;
      result.value = { url: URL.createObjectURL(blob), name };
    });
  }

  const cancel = () => controller?.abort();

  return { file, info, status, progress, error, result, start, end, output, canExport, open, exportFile, cancel };
});
