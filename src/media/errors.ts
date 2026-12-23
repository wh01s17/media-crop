export type ErrorCode =
  | 'UNSUPPORTED_FILE'
  | 'UNSUPPORTED_CODEC'
  | 'NO_H264_ENCODER'
  | 'NO_AUDIO_TRACK'
  | 'NO_VIDEO_TRACK'
  | 'INVALID_TRIM'
  | 'TRACK_DISCARDED'
  | 'INVALID_CUE'
  | 'CUE_MISMATCH'
  | 'DISK_FULL'
  | 'FILE_UNREADABLE'
  | 'SAVE_DENIED'
  | 'OUT_OF_MEMORY'
  | 'CODEC_FAILED'
  | 'CANCELLED'
  | 'UNKNOWN';

export class MediaError extends Error {
  constructor(
    readonly code: ErrorCode,
    detail = '',
  ) {
    super(detail || code);
    this.name = 'MediaError';
  }
}

/** Errores del navegador con una explicación útil para quien usa la app. */
const KNOWN: Record<string, ErrorCode> = {
  QuotaExceededError: 'DISK_FULL',
  ConversionCanceledError: 'CANCELLED',
  AbortError: 'CANCELLED',
  UnsupportedInputFormatError: 'UNSUPPORTED_FILE',
  NotReadableError: 'FILE_UNREADABLE',
  NotFoundError: 'FILE_UNREADABLE',
  NotAllowedError: 'SAVE_DENIED',
  NoModificationAllowedError: 'SAVE_DENIED',
  EncodingError: 'CODEC_FAILED',
  OperationError: 'CODEC_FAILED',
};

export function toMediaError(error: unknown): MediaError {
  if (error instanceof MediaError) return error;
  const name = error instanceof Error ? error.name : '';
  const known = KNOWN[name];
  if (known) return new MediaError(known);
  const message = error instanceof Error ? error.message : String(error);
  // Así avisan Chrome, Firefox y Safari cuando el archivo cambia mientras se lee.
  if (name === 'TypeError' && /network error|input stream|load failed/i.test(message)) return new MediaError('FILE_UNREADABLE');
  if (name === 'RangeError' && /alloc|array length|buffer/i.test(message)) return new MediaError('OUT_OF_MEMORY');
  return new MediaError('UNKNOWN', message);
}
