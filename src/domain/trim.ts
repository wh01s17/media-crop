import type { Trim } from './types';

export const isValidTrim = ({ start, end }: Trim, duration: number) =>
  Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start && end <= duration + 1e-3;

/** Límites en muestras enteras: `start` incluido, `end` excluido. */
export const trimToFrames = ({ start, end }: Trim, sampleRate: number) => ({
  start: Math.round(start * sampleRate),
  end: Math.round(end * sampleRate),
});
