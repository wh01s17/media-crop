import type { Peaks } from '../stores/project';
import type { MixLane, Trim } from './types';

/** Audio de la lista del video: una de sus pistas o un archivo añadido. */
export type Lane = {
  id: number;
  name: string;
  /** Sin archivo, es una pista del propio video. */
  file?: File;
  /** Número de pista dentro de su archivo, desde 1. */
  track: number;
  language?: string;
  enabled: boolean;
  /** De 0 a 1. */
  volume: number;
  /** Segundo del video en que entra. */
  at: number;
  /** Parte del audio que suena, en segundos del propio audio. */
  from: number;
  to: number;
  duration: number;
  previewUrl?: string;
  /** El navegador solo reproduce la pista principal de un video. */
  canPreview: boolean;
  peaks?: Peaks;
};

const MIN_LENGTH = 0.01;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

type Clip = Pick<Lane, 'at' | 'from' | 'to' | 'duration'>;

/** Segundo del video en que deja de sonar. */
export const laneEnd = ({ at, from, to }: Omit<Clip, 'duration'>) => at + to - from;

/** Mueve el audio sin cambiar la parte que suena. */
export const moveLane = (at: number, videoDuration: number) => ({
  at: clamp(at, 0, Math.max(0, videoDuration - MIN_LENGTH)),
});

/** Recorta por el principio: el resto sigue sonando en el mismo momento del video. */
export function trimLaneStart({ at, from, to }: Clip, time: number) {
  const shift = clamp(time - at, -Math.min(at, from), to - from - MIN_LENGTH);
  return { at: at + shift, from: from + shift };
}

/** Recorta por el final. */
export const trimLaneEnd = ({ at, from, duration }: Clip, time: number) => ({
  to: clamp(from + time - at, Math.min(duration, from + MIN_LENGTH), duration),
});

/** Cambia la parte que suena sin mover el audio ni cambiar su longitud. */
export function slipLane({ from, to, duration }: Clip, next: number) {
  const length = to - from;
  const start = clamp(next, 0, duration - length);
  return { from: start, to: start + length };
}

/** El objetivo más próximo dentro de la tolerancia o, si no hay, el mismo valor. */
export function snap(value: number, targets: number[], tolerance: number) {
  const distance = (target: number) => Math.abs(target - value);
  const nearest = targets.reduce((best, target) => (distance(target) < distance(best) ? target : best));
  return distance(nearest) <= tolerance ? nearest : value;
}

/** Segundo del archivo añadido que suena en ese momento del video, o `null` si no suena. */
export function laneTime({ at, from, to }: Pick<Lane, 'at' | 'from' | 'to'>, videoTime: number) {
  const time = videoTime - at + from;
  return videoTime < at || time >= to ? null : time;
}

/** Sin cambios respecto al original no hace falta mezclar nada. */
export const isUntouched = (lanes: Lane[]) =>
  lanes.every(({ file, enabled, canPreview, volume }) => (enabled ? !file && canPreview && volume === 1 : !!file || !canPreview));

const KNEE = 0.8;

/**
 * Suaviza lo que se acerca al máximo al sumar varias pistas: por debajo de 0,8 no cambia nada
 * y nunca pasa de 1.
 */
export function softClip(value: number) {
  const level = Math.abs(value);
  if (level <= KNEE) return value;
  return Math.sign(value) * (KNEE + (1 - KNEE) * Math.tanh((level - KNEE) / (1 - KNEE)));
}

/** Pasa de los segundos del video a los del corte: lo anterior al inicio se salta. */
export const toMixLane = (lane: Lane, trim: Trim, key?: number): MixLane => ({
  file: lane.file,
  key,
  track: lane.track,
  volume: lane.volume,
  at: Math.max(0, lane.at - trim.start),
  from: lane.from + Math.max(0, trim.start - lane.at),
  to: lane.to,
  name: lane.name,
  language: lane.language,
});
