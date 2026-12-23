import { isValidTrim } from '../domain/trim';
import { MediaError, toMediaError } from './errors';
import { exportAudio } from './export-audio';
import { exportVideo } from './export-video';
import { openMedia, type OpenedMedia } from './open';
import type { ExportResult, OpenResult, Request, Response } from './protocol';
import { clearTemp, openSink } from './target';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const send = (response: Response) => scope.postMessage(response);
const running = new Map<number, AbortController>();
let current: OpenedMedia | undefined;

scope.onmessage = ({ data }: MessageEvent<Request>) => {
  if (data.type === 'cancel') running.get(data.id)?.abort();
  else void run(data);
};

async function run(request: Exclude<Request, { type: 'cancel' }>) {
  const { id } = request;
  const controller = new AbortController();
  running.set(id, controller);

  let lastSent = 0;
  const onProgress = (ratio: number) => {
    const now = performance.now();
    if (now - lastSent < 100) return;
    lastSent = now;
    send({ type: 'progress', id, ratio: Math.min(1, Math.max(0, ratio)) });
  };

  try {
    const result =
      request.type === 'open'
        ? await open(request.file, onProgress, controller.signal)
        : await exportJob(request, onProgress, controller.signal);
    send({ type: 'done', id, result });
  } catch (error) {
    const { code, message } = toMediaError(controller.signal.aborted ? new MediaError('CANCELLED') : error);
    send({ type: 'error', id, code, detail: message });
  } finally {
    running.delete(id);
  }
}

async function open(file: File, onProgress: (ratio: number) => void, signal: AbortSignal): Promise<OpenResult> {
  current?.input.dispose();
  current = undefined;
  await clearTemp();
  current = await openMedia(file, onProgress, signal);
  return { info: current.info, preview: current.preview };
}

async function exportJob(
  { job, destination }: Extract<Request, { type: 'export' }>,
  onProgress: (ratio: number) => void,
  signal: AbortSignal,
): Promise<ExportResult> {
  if (!current) throw new MediaError('UNKNOWN', 'No hay ningún archivo abierto');
  if (!isValidTrim(job.trim, current.info.duration)) throw new MediaError('INVALID_TRIM');

  const sink = await openSink(destination);
  try {
    if (job.kind === 'video') await exportVideo(current, job, sink, onProgress, signal);
    else await exportAudio(current, job, sink, onProgress, signal);
    return { blob: await sink.close() };
  } catch (error) {
    await sink.abort().catch(() => {});
    throw error;
  }
}
