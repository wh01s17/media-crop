import type { BitDepth, ExportJob } from './types';

/** Por encima de este tamaño la salida no se guarda en memoria. */
export const MEMORY_LIMIT_BYTES = 100_000_000;

type AudioShape = { sampleRate: number; channels: number; bitDepth: BitDepth };

/** Tamaño estimado de la salida en bytes. Para FLAC y WV es un máximo. */
export function estimateBytes(job: ExportJob, audio?: AudioShape): number {
  const duration = job.trim.end - job.trim.start;
  if (job.kind === 'video') {
    const tracks = job.mix?.separate ? job.mix.lanes.length : 1;
    return (duration * (job.videoBitrate + job.audioBitrate * tracks)) / 8;
  }
  if (job.format === 'mp3' || job.format === 'm4a') return (duration * (job.bitrate ?? 192_000)) / 8;
  if (!audio) return Infinity;
  const bits = audio.bitDepth === 'float' ? 32 : audio.bitDepth;
  return (duration * audio.sampleRate * audio.channels * bits) / 8;
}
