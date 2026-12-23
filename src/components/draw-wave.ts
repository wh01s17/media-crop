import type { View } from '../domain/view';
import type { Peaks } from '../stores/project';

type Wave = {
  peaks?: Peaks;
  duration: number;
  /** Segundos del audio que ocupan todo el ancho. */
  view: View;
  width: number;
  height: number;
  gain?: number;
};

/** Ajusta el lienzo a la pantalla y devuelve su contexto en píxeles CSS. */
export function prepareCanvas(canvas: HTMLCanvasElement, width: number, height: number) {
  const ratio = window.devicePixelRatio;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext('2d')!;
  context.scale(ratio, ratio);
  return context;
}

/** Dibuja con el color actual la onda entre dos píxeles. */
export function drawWave(
  context: CanvasRenderingContext2D,
  { peaks, duration, view, width, height, gain = 1 }: Wave,
  left: number,
  right: number,
) {
  const { data, ready = 0, total = 0 } = peaks ?? {};
  const perPixel = ((view.end - view.start) / width / duration) * total;
  const origin = (view.start / duration) * total;
  const middle = height / 2;
  const scale = middle * 0.9 * gain;
  for (let column = Math.floor(left); column < right; column++) {
    let low = 0;
    let high = 0;
    if (data) {
      const first = Math.max(0, Math.floor(origin + column * perPixel));
      const last = Math.min(ready, Math.max(first + 1, Math.ceil(first + perPixel)));
      for (let i = first; i < last; i++) {
        low = Math.min(low, data[i * 2]!);
        high = Math.max(high, data[i * 2 + 1]!);
      }
    }
    const start = Math.max(left, column);
    context.fillRect(start, middle - high * scale, Math.min(right, column + 1) - start, Math.max(1, (high - low) * scale));
  }
}
