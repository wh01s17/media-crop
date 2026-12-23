import type { MixLane } from './types';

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
  /** Segundos desde el inicio del corte hasta que entra. Solo en archivos añadidos. */
  at: number;
  /** Segundos que se saltan del principio. Solo en archivos añadidos. */
  from: number;
  duration: number;
  previewUrl?: string;
  /** El navegador solo reproduce la pista principal de un video. */
  canPreview: boolean;
};

/** Segundo del archivo añadido que suena en ese momento del corte, o `null` si no suena. */
export function laneTime({ at, from, duration }: Pick<Lane, 'at' | 'from' | 'duration'>, clipTime: number) {
  const time = clipTime - at + from;
  return clipTime < at || time >= duration ? null : time;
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

export const toMixLane = (lane: Lane, key?: number): MixLane => ({
  file: lane.file,
  key,
  track: lane.track,
  volume: lane.volume,
  at: lane.at,
  from: lane.from,
  name: lane.name,
  language: lane.language,
});
