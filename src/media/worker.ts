import { estimateBytes } from '../domain/estimate';
import { isValidTrim } from '../domain/trim';
import { MediaError, toMediaError } from './errors';
import { exportAudio } from './export-audio';
import { exportParts } from './export-parts';
import { exportVideo } from './export-video';
import { MediaLibrary } from './library';
import { inspectMedia, type OpenedMedia } from './open';
import { computePeaks } from './peaks';
import type { ExportResult, OpenResult, Request, Response } from './protocol';
import { saveToDirectory, saveToZip, type Produce } from './save-many';
import { splitTracks } from './split';
import { clearTemp, ensureSpace, openSink, removeTemp } from './target';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const send = (response: Response) => scope.postMessage(response);
const running = new Map<number, AbortController>();
const library = new MediaLibrary();
/** Audio del editor. */
let current: OpenedMedia | undefined;
/** Temporal del último resultado, que se conserva hasta el siguiente para poder descargarlo. */
let lastResult: string | undefined;

// Restos de pestañas cerradas a mitad de un trabajo.
void clearTemp({ own: false }).catch(() => {});

async function keepResult(create: () => Promise<Blob | undefined>): Promise<ExportResult> {
  if (lastResult) await removeTemp(lastResult);
  lastResult = undefined;
  const blob = await create();
  if (blob instanceof File) lastResult = blob.name;
  return { blob };
}

scope.onmessage = ({ data }: MessageEvent<Request>) => {
  if (data.type === 'cancel') running.get(data.id)?.abort();
  else void run(data);
};

async function run(request: Exclude<Request, { type: 'cancel' }>) {
  const { id } = request;
  const controller = new AbortController();
  running.set(id, controller);

  let lastSent = 0;
  const onProgress = (ratio: number, track?: number) => {
    const now = performance.now();
    if (now - lastSent < 100) return;
    lastSent = now;
    send({ type: 'progress', id, ratio: Math.min(1, Math.max(0, ratio)), track });
  };

  try {
    const result = await handle(request, onProgress, controller.signal);
    send({ type: 'done', id, result });
  } catch (error) {
    const { code, message } = toMediaError(controller.signal.aborted ? new MediaError('CANCELLED') : error);
    send({ type: 'error', id, code, detail: message });
  } finally {
    running.delete(id);
  }
}

async function handle(
  request: Exclude<Request, { type: 'cancel' }>,
  onProgress: (ratio: number, track?: number) => void,
  signal: AbortSignal,
) {
  switch (request.type) {
    case 'open':
      return open(request, onProgress, signal);
    case 'prepare': {
      const { key, file, sampleRate } = request;
      const { info, preview } = await library.get(key, file, { onProgress, signal, sampleRate });
      return { info, preview };
    }
    case 'release':
      await library.clear(current);
      return undefined;
    case 'inspect':
      return { info: await inspectMedia(request.file, { onProgress, signal, sampleRate: request.sampleRate }) };
    case 'export':
      return keepResult(() => exportJob(request, onProgress, signal));
    case 'split': {
      const { job, directory } = request;
      const context = { library, onProgress, signal };
      const media = current;
      if (!media) throw new MediaError('UNKNOWN', 'No hay ningún archivo abierto');
      const produce: Produce = (open) =>
        job.kind === 'parts' ? exportParts(media, job, open, context) : splitTracks(job, open, context);
      if (!directory) {
        // El ZIP y, a la vez, el temporal de una parte.
        if (job.kind === 'parts') await ensureSpace(estimateBytes(job.video) * (1 + 1 / job.parts.length));
        return keepResult(() => saveToZip(produce, job.folder));
      }
      await saveToDirectory(produce, directory);
      return {};
    }
    case 'peaks': {
      const { id, file, key, track } = request;
      const media = file ? await library.get(key!, file, { onProgress, signal }) : current;
      if (!media) throw new MediaError('UNKNOWN', 'No hay ningún archivo abierto');
      await computePeaks(media, track, (chunk) => send({ type: 'peaks', id, chunk }), signal);
      return undefined;
    }
  }
}

async function open(
  { file, key, sampleRate, keep }: Extract<Request, { type: 'open' }>,
  onProgress: (ratio: number) => void,
  signal: AbortSignal,
): Promise<OpenResult> {
  if (!keep) {
    current = undefined;
    await library.clear();
    await clearTemp({ own: true });
    lastResult = undefined;
  }
  // Si falla o se cancela, sigue abierto el anterior.
  current = await library.get(key, file, { onProgress, signal, sampleRate });
  return { info: current.info, preview: current.preview };
}

async function exportJob(
  { job, destination }: Extract<Request, { type: 'export' }>,
  onProgress: (ratio: number) => void,
  signal: AbortSignal,
): Promise<Blob | undefined> {
  if (!current) throw new MediaError('UNKNOWN', 'No hay ningún archivo abierto');
  if (!isValidTrim(job.trim, current.info.duration)) throw new MediaError('INVALID_TRIM');

  if (destination.type === 'opfs') await ensureSpace(estimateBytes(job, current.info.audio));
  const sink = await openSink(destination);
  try {
    if (job.kind === 'video') await exportVideo(current, job, sink, library, onProgress, signal);
    else await exportAudio(current, job, sink, onProgress, signal);
    return await sink.close();
  } catch (error) {
    await sink.abort().catch(() => {});
    throw error;
  }
}
