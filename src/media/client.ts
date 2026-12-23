import type { ExportJob, SplitJob } from '../domain/types';
import { MediaError } from './errors';
import type { Destination, ExportResult, OpenResult, PeaksChunk, Request, Response } from './protocol';

type Pending = {
  resolve(result: OpenResult | ExportResult | undefined): void;
  reject(error: MediaError): void;
  onProgress?: (ratio: number, track?: number) => void;
  onPeaks?: (chunk: PeaksChunk) => void;
};

type Options = Pick<Pending, 'onProgress' | 'onPeaks'> & { signal?: AbortSignal };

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

  open(file: File, sampleRate?: number, options?: Options) {
    return this.send((id) => ({ type: 'open', id, file, sampleRate }), options) as Promise<OpenResult>;
  }

  inspect(file: File, sampleRate?: number, options?: Options) {
    return this.send((id) => ({ type: 'inspect', id, file, sampleRate }), options) as Promise<OpenResult>;
  }

  peaks(onPeaks: (chunk: PeaksChunk) => void, signal: AbortSignal) {
    return this.send((id) => ({ type: 'peaks', id }), { onPeaks, signal }) as Promise<undefined>;
  }

  export(job: ExportJob, destination: Destination, options?: Options) {
    return this.send((id) => ({ type: 'export', id, job, destination }), options) as Promise<ExportResult>;
  }

  split(job: SplitJob, directory: FileSystemDirectoryHandle | undefined, options?: Options) {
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
