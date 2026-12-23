import type { ExportJob } from '../domain/types';
import { MediaError } from './errors';
import type { Destination, ExportResult, OpenResult, Request, Response } from './protocol';

type Pending = {
  resolve(result: OpenResult | ExportResult): void;
  reject(error: MediaError): void;
  onProgress?: (ratio: number) => void;
};

type Options = { onProgress?: (ratio: number) => void; signal?: AbortSignal };

/** Única puerta de la interfaz hacia el worker multimedia. */
export class MediaClient {
  private readonly worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;

  constructor() {
    this.worker.onmessage = ({ data }: MessageEvent<Response>) => {
      const request = this.pending.get(data.id);
      if (!request) return;
      if (data.type === 'progress') return request.onProgress?.(data.ratio);
      this.pending.delete(data.id);
      if (data.type === 'done') request.resolve(data.result);
      else request.reject(new MediaError(data.code, data.detail));
    };
    this.worker.onerror = ({ message }) => {
      for (const { reject } of this.pending.values()) reject(new MediaError('UNKNOWN', message));
      this.pending.clear();
    };
  }

  open(file: File, options?: Options) {
    return this.send((id) => ({ type: 'open', id, file }), options) as Promise<OpenResult>;
  }

  export(job: ExportJob, destination: Destination, options?: Options) {
    return this.send((id) => ({ type: 'export', id, job, destination }), options) as Promise<ExportResult>;
  }

  private send(create: (id: number) => Request, { onProgress, signal }: Options = {}) {
    const id = this.nextId++;
    return new Promise<OpenResult | ExportResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onProgress });
      signal?.addEventListener('abort', () => this.worker.postMessage({ type: 'cancel', id } satisfies Request), {
        once: true,
      });
      this.worker.postMessage(create(id));
    });
  }
}
