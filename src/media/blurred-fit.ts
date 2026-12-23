import type { Size } from '../domain/types';

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** Dibuja la imagen entera en un rectángulo, que puede salirse del lienzo. */
type DrawImage = (context: Context, x: number, y: number, width: number, height: number) => void;

/**
 * Lado mayor de cada reducción del fondo. Son fijos para que el difuminado no dependa del tamaño
 * del lienzo. Cuanto menor es el último, más difuminado queda.
 */
const LEVELS = [384, 192, 96, 48, 24];

/**
 * Compone el video completo sobre una copia difuminada que llena el formato. Lo usan la vista
 * previa y la exportación, para que se vean igual.
 *
 * Difumina reduciendo y ampliando por pasos, porque `ctx.filter` no funciona en todos los navegadores.
 * Lo caro es pintar píxeles: la imagen se dibuja una sola vez, el fondo sale de esa copia y solo se
 * pinta en las franjas que quedan a la vista.
 */
export class BlurredFit {
  private readonly levels: OffscreenCanvasRenderingContext2D[];

  constructor(private readonly size: Size) {
    const side = (length: number, level: number) =>
      Math.max(2, Math.round((length / Math.max(size.width, size.height)) * level));
    this.levels = LEVELS.map(
      (level) =>
        new OffscreenCanvas(side(size.width, level), side(size.height, level)).getContext('2d', { alpha: false })!,
    );
  }

  draw(context: Context, image: Size, drawImage: DrawImage) {
    const { width, height } = this.size;
    const contain = Math.min(width / image.width, height / image.height);
    const cover = Math.max(width / image.width, height / image.height);
    const left = (width - image.width * contain) / 2;
    const top = (height - image.height * contain) / 2;
    context.imageSmoothingQuality = 'medium';
    drawImage(context, left, top, width - 2 * left, height - 2 * top);
    if (left < 0.5 && top < 0.5) return;

    // La parte central de la imagen, la que llenaría el formato, reducida y ampliada de nuevo.
    const [first, ...rest] = this.levels as [OffscreenCanvasRenderingContext2D, ...OffscreenCanvasRenderingContext2D[]];
    const part = { width: (width * contain) / cover, height: (height * contain) / cover };
    first.imageSmoothingQuality = 'medium';
    first.drawImage(
      context.canvas,
      (width - part.width) / 2,
      (height - part.height) / 2,
      part.width,
      part.height,
      0,
      0,
      first.canvas.width,
      first.canvas.height,
    );
    let previous = first.canvas;
    for (const level of [...rest, ...this.levels.slice(0, -1).reverse()]) {
      level.drawImage(previous, 0, 0, level.canvas.width, level.canvas.height);
      previous = level.canvas;
    }

    // Dos franjas, a los lados o arriba y abajo, en píxeles enteros para que no quede una línea.
    context.imageSmoothingQuality = 'low';
    const bar = left > top ? { width: Math.ceil(left), height } : { width, height: Math.ceil(top) };
    const [scaleX, scaleY] = [previous.width / width, previous.height / height];
    for (const [x, y] of [[0, 0], [width - bar.width, height - bar.height]] as const) {
      context.drawImage(
        previous,
        x * scaleX,
        y * scaleY,
        bar.width * scaleX,
        bar.height * scaleY,
        x,
        y,
        bar.width,
        bar.height,
      );
    }
  }
}
