import { describe, expect, it } from 'vitest';
import { MediaError, toMediaError } from '../../src/media/errors';

describe('errores del navegador', () => {
  it.each([
    [new DOMException('', 'QuotaExceededError'), 'DISK_FULL'],
    [new DOMException('', 'NotReadableError'), 'FILE_UNREADABLE'],
    [new DOMException('', 'NotAllowedError'), 'SAVE_DENIED'],
    [new DOMException('', 'EncodingError'), 'CODEC_FAILED'],
    [new DOMException('', 'AbortError'), 'CANCELLED'],
    [new TypeError('network error'), 'FILE_UNREADABLE'],
    [new RangeError('Array buffer allocation failed'), 'OUT_OF_MEMORY'],
    [new RangeError('Invalid time value'), 'UNKNOWN'],
    [new MediaError('INVALID_CUE', 'línea 3'), 'INVALID_CUE'],
    ['texto', 'UNKNOWN'],
  ])('%s', (error, code) => expect(toMediaError(error).code).toBe(code));
});
