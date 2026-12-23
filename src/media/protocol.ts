import type { ExportJob, MediaInfo } from '../domain/types';
import type { ErrorCode } from './errors';

/** Dónde escribe el worker el resultado. */
export type Destination =
  | { type: 'memory' }
  | { type: 'opfs' }
  | { type: 'file'; handle: FileSystemFileHandle };

export type Request =
  | { type: 'open'; id: number; file: File }
  | { type: 'export'; id: number; job: ExportJob; destination: Destination }
  | { type: 'cancel'; id: number };

export type OpenResult = {
  info: MediaInfo;
  /** WAV temporal que sustituye al original en la vista previa (WV y DSD). */
  preview?: File;
};

/** Sin `blob` cuando se escribió directamente en el archivo del usuario. */
export type ExportResult = { blob?: Blob };

export type Response =
  | { type: 'progress'; id: number; ratio: number }
  | { type: 'done'; id: number; result: OpenResult | ExportResult }
  | { type: 'error'; id: number; code: ErrorCode; detail: string };
