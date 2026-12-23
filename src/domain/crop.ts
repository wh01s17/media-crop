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
