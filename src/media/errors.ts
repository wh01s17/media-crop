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

export function toMediaError(error: unknown): MediaError {
  if (error instanceof MediaError) return error;
  const name = error instanceof Error ? error.name : '';
  if (name === 'QuotaExceededError') return new MediaError('DISK_FULL');
  if (name === 'ConversionCanceledError' || name === 'AbortError') return new MediaError('CANCELLED');
  if (name === 'UnsupportedInputFormatError') return new MediaError('UNSUPPORTED_FILE');
  return new MediaError('UNKNOWN', error instanceof Error ? error.message : String(error));
}
