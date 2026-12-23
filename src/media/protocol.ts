import type { ExportJob, MediaInfo, PartsJob, SplitJob } from '../domain/types';
import type { ErrorCode } from './errors';

/** Dónde escribe el worker el resultado. */
export type Destination =
  | { type: 'memory' }
  | { type: 'opfs' }
  | { type: 'file'; handle: FileSystemFileHandle };

export type Request =
  /** Con `keep` se conservan los demás audios abiertos, que son del mismo álbum. */
  | { type: 'open'; id: number; file: File; key: number; sampleRate?: number; keep?: boolean }
  /** Abre otro audio sin cambiar el del editor: del mismo álbum o para añadirlo a un video. */
  | { type: 'prepare'; id: number; file: File; key: number; sampleRate?: number }
  /** Cierra todos los audios menos el del editor. */
  | { type: 'release'; id: number }
  /** Datos de otro audio sin cambiar el que está abierto. */
  | { type: 'inspect'; id: number; file: File; sampleRate?: number }
  /** Sin archivo, el del editor; sin número de pista, la principal. */
  | { type: 'peaks'; id: number; file?: File; key?: number; track?: number }
  | { type: 'export'; id: number; job: ExportJob; destination: Destination }
  /** Sin carpeta de destino se devuelve un ZIP. */
  | { type: 'split'; id: number; job: SplitJob | PartsJob; directory?: FileSystemDirectoryHandle }
  | { type: 'cancel'; id: number };

export type OpenResult = {
  info: MediaInfo;
  /** WAV temporal que sustituye al original en la vista previa (WV y DSD). */
  preview?: File;
};

/** Pares mínimo y máximo de los tramos que empiezan en `offset`. */
export type PeaksChunk = { total: number; offset: number; data: Float32Array<ArrayBuffer> };

/** Sin `blob` cuando se escribió directamente en el archivo del usuario. */
export type ExportResult = { blob?: Blob };

export type Response =
  | { type: 'progress'; id: number; ratio: number; track?: number }
  | { type: 'peaks'; id: number; chunk: PeaksChunk }
  | { type: 'done'; id: number; result: OpenResult | ExportResult | undefined }
  | { type: 'error'; id: number; code: ErrorCode; detail: string };
