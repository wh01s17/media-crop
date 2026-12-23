import lengths from '../config/part-lengths.json';
import { safeName } from './filename';
import type { Trim, VideoJob } from './types';

/** Duración máxima de un video en cada red. */
export const PART_LENGTHS: readonly { id: string; name: string; seconds: number }[] = lengths;

/** Longitud mínima de una parte al mover los cortes. */
export const MIN_PART = 0.1;
const MAX_PARTS = 200;
/** Un resto más corto se queda en la última parte. */
const TOLERANCE = 0.05;

/** Puntos de corte para que cada parte dure `seconds`; la última se queda con el resto. */
export function cutsEvery({ start, end }: Trim, seconds: number): number[] {
  const length = Math.max(seconds, 1, (end - start) / MAX_PARTS);
  const count = Math.ceil((end - start - TOLERANCE) / length);
  return Array.from({ length: Math.max(0, count - 1) }, (_, i) => start + (i + 1) * length);
}

/** Partes del tramo; los cortes que quedan fuera no cuentan. */
export function splitAt({ start, end }: Trim, cuts: number[]): Trim[] {
  const inside = cuts.filter((cut) => cut > start && cut < end).sort((a, b) => a - b);
  const edges = [start, ...inside, end];
  return edges.slice(1).map((edge, i) => ({ start: edges[i]!, end: edge }));
}

/** Añade un corte, salvo si queda pegado a otro o a los extremos. */
export function addCut(cuts: number[], time: number, { start, end }: Trim): number[] {
  if ([start, end, ...cuts].some((other) => Math.abs(other - time) < MIN_PART) || time < start || time > end) return cuts;
  return [...cuts, time].sort((a, b) => a - b);
}

/** Corta en ese instante o, si ahí no cabe un corte, por la mitad de la parte más larga. */
export function addCutNear(cuts: number[], time: number, trim: Trim): number[] {
  const added = addCut(cuts, time, trim);
  if (added !== cuts) return added;
  const longest = splitAt(trim, cuts).reduce((best, part) =>
    part.end - part.start > best.end - best.start + 1e-6 ? part : best,
  );
  return addCut(cuts, (longest.start + longest.end) / 2, trim);
}

/** Mueve un corte sin pasar de los vecinos. */
export function moveCut(cuts: number[], index: number, time: number, { start, end }: Trim): number[] {
  const low = (cuts[index - 1] ?? start) + MIN_PART;
  const high = (cuts[index + 1] ?? end) - MIN_PART;
  return cuts.map((cut, i) => (i === index ? Math.max(low, Math.min(time, high)) : cut));
}

/** El mismo trabajo para una sola parte, con los audios añadidos en su sitio. */
export function partJob(job: VideoJob, trim: Trim): VideoJob {
  const offset = trim.start - job.trim.start;
  const lanes = job.mix?.lanes.map((lane) => ({
    ...lane,
    at: Math.max(0, lane.at - offset),
    from: lane.from + (lane.file ? Math.max(0, offset - lane.at) : 0),
  }));
  return { ...job, trim, mix: job.mix && { ...job.mix, lanes: lanes! } };
}

export function partFileNames(source: string, count: number) {
  const base = safeName(source.replace(/\.[^.]+$/, '')) || 'video';
  const digits = Math.max(2, String(count).length);
  return {
    folder: `${base} - partes`,
    files: Array.from({ length: count }, (_, i) => `${base} - parte ${String(i + 1).padStart(digits, '0')}.mp4`),
  };
}
