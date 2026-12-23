import type { DsdSegment } from './dsd';
import { MediaError } from './errors';

const MAX_WORKERS = 4;

type Reply = { planes: Float32Array[]; error?: undefined } | { error: string };

/** Reparte la conversión de DSD entre varios workers, dejando un núcleo libre para la interfaz. */
export function createDsdPool() {
  const parallel = Math.min(MAX_WORKERS, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
  const idle = Array.from(
    { length: parallel },
    () => new Worker(new URL('./dsd-worker.ts', import.meta.url), { type: 'module' }),
  );
  const workers = [...idle];

  return {
    parallel,
    /** Admite como máximo `parallel` tramos a la vez. */
    convert(segment: DsdSegment) {
      const worker = idle.pop()!;
      return new Promise<Float32Array[]>((resolve, reject) => {
        worker.onmessage = ({ data }: MessageEvent<Reply>) => {
          idle.push(worker);
          if (data.error === undefined) resolve(data.planes);
          else reject(new MediaError('UNKNOWN', data.error));
        };
        worker.onerror = ({ message }) => reject(new MediaError('UNKNOWN', message));
        worker.postMessage(segment);
      });
    },
    close: () => workers.forEach((worker) => worker.terminate()),
  };
}
