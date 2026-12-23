import type { CropRect, Size } from './types';

export type PixelRect = { left: number; top: number; width: number; height: number };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** H.264 exige dimensiones pares. */
export const toEven = (value: number) => Math.max(2, Math.round(value / 2) * 2);

/** El mayor recorte centrado con la proporción pedida. */
export function centeredCrop(source: Size, target: Size): CropRect {
  const sourceRatio = source.width / source.height;
  const targetRatio = target.width / target.height;
  const width = Math.min(1, targetRatio / sourceRatio);
  const height = Math.min(1, sourceRatio / targetRatio);
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
}

/** Convierte un recorte normalizado a píxeles enteros que caben en la imagen. */
export function cropToPixels(rect: CropRect, source: Size): PixelRect {
  const width = clamp(Math.round(rect.width * source.width), 1, source.width);
  const height = clamp(Math.round(rect.height * source.height), 1, source.height);
  return {
    left: clamp(Math.round(rect.x * source.width), 0, source.width - width),
    top: clamp(Math.round(rect.y * source.height), 0, source.height - height),
    width,
    height,
  };
}

export type Corner = 'nw' | 'ne' | 'sw' | 'se';
export type Handle = Corner | 'n' | 'e' | 's' | 'w';

/** Lado mínimo del marco, como fracción de la imagen. */
const MIN_SIDE = 0.05;

/** Proporción entre ancho y alto normalizados que da `target` sobre esta imagen. */
export const normalizedRatio = (source: Size, target: Size) =>
  target.width / target.height / (source.width / source.height);

export function moveCrop(rect: CropRect, dx: number, dy: number): CropRect {
  return { ...rect, x: clamp(rect.x + dx, 0, 1 - rect.width), y: clamp(rect.y + dy, 0, 1 - rect.height) };
}

/** Lleva el centro del marco a un punto, sin salirse de la imagen. */
export const centerCropAt = (rect: CropRect, x: number, y: number) =>
  moveCrop(rect, x - rect.x - rect.width / 2, y - rect.y - rect.height / 2);

/** Cambia el tamaño dejando fijo el lado o la esquina opuestos. Con `ratio` se mantiene la proporción. */
export function resizeCrop(rect: CropRect, handle: Handle, dx: number, dy: number, ratio?: number): CropRect {
  const west = handle.includes('w');
  const north = handle.includes('n');
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const maxWidth = west ? right : 1 - rect.x;
  const maxHeight = north ? bottom : 1 - rect.y;
  let width = rect.width + (west ? -dx : handle.includes('e') ? dx : 0);
  let height = rect.height + (north ? -dy : handle.includes('s') ? dy : 0);

  if (ratio) {
    // Manda el eje que más se ha movido.
    const wanted = Math.abs(width - rect.width) >= Math.abs(height - rect.height) * ratio ? width : height * ratio;
    const min = Math.max(MIN_SIDE, MIN_SIDE * ratio);
    const max = Math.min(maxWidth, maxHeight * ratio);
    width = clamp(wanted, Math.min(min, max), max);
    height = width / ratio;
  } else {
    width = clamp(width, Math.min(MIN_SIDE, maxWidth), maxWidth);
    height = clamp(height, Math.min(MIN_SIDE, maxHeight), maxHeight);
  }
  return { x: west ? right - width : rect.x, y: north ? bottom - height : rect.y, width, height };
}

/** Amplía o reduce el marco desde su centro. */
export function scaleCrop(rect: CropRect, factor: number): CropRect {
  const max = Math.min(1 / rect.width, 1 / rect.height);
  const min = Math.min(1, MIN_SIDE / Math.min(rect.width, rect.height));
  const scale = clamp(factor, min, max);
  const width = rect.width * scale;
  const height = rect.height * scale;
  const x = rect.x + (rect.width - width) / 2;
  const y = rect.y + (rect.height - height) / 2;
  return moveCrop({ x, y, width, height }, 0, 0);
}

const evenDown = (value: number) => Math.max(2, Math.floor(value / 2) * 2);

/**
 * Lo que se exporta. Con proporción libre el tamaño es el del recorte: se ajusta a píxeles pares
 * para que la imagen no se reescale.
 */
export function cropOutput(rect: CropRect, source: Size, target?: Size): { crop: CropRect; size: Size } {
  if (target) return { crop: rect, size: target };
  const { left, top, width, height } = cropToPixels(rect, source);
  const size = { width: evenDown(width), height: evenDown(height) };
  return {
    crop: {
      x: left / source.width,
      y: top / source.height,
      width: size.width / source.width,
      height: size.height / source.height,
    },
    size,
  };
}

/** Lado mayor de los formatos que solo fijan la proporción, si el original no es más grande. */
const MAX_FIT_SIDE = 1920;

/** El menor lienzo con esa proporción en el que cabe la imagen entera sin ampliarla. */
export function fitSize(source: Size, ratio: Size): Size {
  const scale = Math.max(source.width / ratio.width, source.height / ratio.height);
  const side = scale * Math.max(ratio.width, ratio.height);
  const limited = scale * Math.min(1, Math.max(MAX_FIT_SIDE, source.width, source.height) / side);
  return { width: toEven(ratio.width * limited), height: toEven(ratio.height * limited) };
}

/** 8 Mbps a 1080×1920 y proporcional en los demás tamaños. */
export const videoBitrate = ({ width, height }: Size) =>
  Math.round(clamp((8_000_000 * width * height) / (1080 * 1920), 1_000_000, 40_000_000));
