import type { ExportJob, PartsJob, SplitJob } from '../domain/types';
import { MediaError } from './errors';
import type { Destination, ExportResult, OpenResult, PeaksChunk, Request, Response } from './protocol';

type Pending = {
  resolve(result: OpenResult | ExportResult | undefined): void;
  reject(error: MediaError): void;
  onProgress?: (ratio: number, track?: number) => void;
  onPeaks?: (chunk: PeaksChunk) => void;
};

type Options = Pick<Pending, 'onProgress' | 'onPeaks'> & { signal?: AbortSignal };

const keys = new WeakMap<File, number>();
let nextKey = 1;

/** El worker recibe copias de cada `File`: necesita un número para saber que es el mismo. */
export function fileKey(file: File) {
  const key = keys.get(file) ?? nextKey++;
  keys.set(file, key);
  return key;
}

/** Única puerta de la interfaz hacia el worker multimedia. */
class MediaClient {
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<Response>) => {
      const request = this.pending.get(data.id);
      if (!request) return;
      if (data.type === 'progress') return request.onProgress?.(data.ratio, data.track);
      if (data.type === 'peaks') return request.onPeaks?.(data.chunk);
      this.pending.delete(data.id);
      if (data.type === 'done') request.resolve(data.result);
      else request.reject(new MediaError(data.code, data.detail));
    };
    this.worker.onerror = ({ message }) => {
      for (const { reject } of this.pending.values()) reject(new MediaError('UNKNOWN', message));
      this.pending.clear();
    };
  }

  open(file: File, { sampleRate, keep }: { sampleRate?: number; keep?: boolean }, options?: Options) {
    const key = fileKey(file);
    return this.send((id) => ({ type: 'open', id, file, key, sampleRate, keep }), options) as Promise<OpenResult>;
  }

  prepare(file: File, sampleRate?: number, options?: Options) {
    const key = fileKey(file);
    return this.send((id) => ({ type: 'prepare', id, file, key, sampleRate }), options) as Promise<OpenResult>;
  }

  release() {
    return this.send((id) => ({ type: 'release', id })) as Promise<undefined>;
  }

  inspect(file: File, sampleRate?: number, options?: Options) {
    return this.send((id) => ({ type: 'inspect', id, file, sampleRate }), options) as Promise<OpenResult>;
  }

  peaks(onPeaks: (chunk: PeaksChunk) => void, signal: AbortSignal, { file, track }: { file?: File; track?: number } = {}) {
    return this.send((id) => ({ type: 'peaks', id, file, key: file && fileKey(file), track }), { onPeaks, signal }) as Promise<undefined>;
  }

  export(job: ExportJob, destination: Destination, options?: Options) {
    return this.send((id) => ({ type: 'export', id, job, destination }), options) as Promise<ExportResult>;
  }

  split(job: SplitJob | PartsJob, directory: FileSystemDirectoryHandle | undefined, options?: Options) {
    return this.send((id) => ({ type: 'split', id, job, directory }), options) as Promise<ExportResult>;
  }

  private send(create: (id: number) => Request, { signal, ...listeners }: Options = {}) {
    const id = this.nextId++;
    return new Promise<OpenResult | ExportResult | undefined>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, ...listeners });
      signal?.addEventListener('abort', () => this.worker.postMessage({ type: 'cancel', id } satisfies Request), {
        once: true,
      });
      this.worker.postMessage(create(id));
    });
  }
}

export const mediaClient = new MediaClient();
