import { describe, expect, it } from 'vitest';
import {
  centerCropAt,
  centeredCrop,
  cropOutput,
  cropToPixels,
  fitSize,
  moveCrop,
  normalizedRatio,
  resizeCrop,
  scaleCrop,
  videoBitrate,
  type Handle,
} from '../../src/domain/crop';
import { PRESETS, presetRatio, presetSize } from '../../src/domain/presets';

const source = { width: 1920, height: 1080 };
const story = { width: 1080, height: 1920 };
const ratio = normalizedRatio(source, story);
const inside = ({ x, y, width, height }: ReturnType<typeof moveCrop>) =>
  x >= -1e-9 && y >= -1e-9 && x + width <= 1 + 1e-9 && y + height <= 1 + 1e-9 && width > 0 && height > 0;

describe('marco de recorte', () => {
  it('se mueve sin salirse ni cambiar de tamaño', () => {
    const rect = centeredCrop(source, story);
    expect(moveCrop(rect, 5, 0)).toEqual({ ...rect, x: 1 - rect.width });
    expect(moveCrop(rect, -5, -5)).toEqual({ ...rect, x: 0, y: 0 });
    expect(centerCropAt(rect, 0.5, 0.9).x).toBeCloseTo(rect.x);
    expect(centerCropAt(rect, 1, 0.5).x).toBeCloseTo(1 - rect.width);
  });

  it('cualquier gesto respeta los límites y la proporción', () => {
    const start = scaleCrop(centeredCrop(source, story), 0.6);
    const steps = [-2, -0.3, -0.01, 0, 0.02, 0.4, 2];
    for (const handle of ['nw', 'ne', 'sw', 'se'] as Handle[]) {
      for (const dx of steps) {
        for (const dy of steps) {
          const rect = resizeCrop(start, handle, dx, dy, ratio);
          expect(inside(rect)).toBe(true);
          expect(rect.width / rect.height).toBeCloseTo(ratio, 6);
          const free = resizeCrop(start, handle, dx, dy);
          expect(inside(free)).toBe(true);
        }
      }
    }
  });

  it('deja fijo el lado opuesto', () => {
    const rect = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };
    const moved = resizeCrop(rect, 'nw', 0.1, 0.1);
    expect([moved.x + moved.width, moved.y + moved.height]).toEqual([expect.closeTo(0.6), expect.closeTo(0.6)]);
    expect(resizeCrop(rect, 'e', 0.1, 0.3)).toEqual({ ...rect, width: expect.closeTo(0.5) });
    expect(resizeCrop(rect, 'n', 0.3, -0.1)).toEqual({ ...rect, y: expect.closeTo(0.1), height: expect.closeTo(0.5) });
  });

  it('amplía hasta el borde y reduce hasta el mínimo', () => {
    const rect = centeredCrop(source, story);
    expect(scaleCrop(rect, 10).height).toBeCloseTo(1);
    const small = scaleCrop(rect, 0.0001);
    expect(Math.min(small.width, small.height)).toBeCloseTo(0.05);
    expect(scaleCrop(small, 0.5)).toEqual(small);
  });

  it('en libre exporta los píxeles exactos del marco, siempre pares', () => {
    for (const image of [source, { width: 1279, height: 719 }]) {
      const rect = { x: 0.1234, y: 0.2345, width: 0.3333, height: 0.4567 };
      const { crop, size } = cropOutput(rect, image);
      const pixels = cropToPixels(crop, image);
      expect([size.width % 2, size.height % 2]).toEqual([0, 0]);
      expect(pixels).toMatchObject(size);
      expect(cropOutput({ x: 0, y: 0, width: 1, height: 1 }, image).size.width).toBeLessThanOrEqual(image.width);
    }
  });

  it.each([source, { width: 1080, height: 1920 }, { width: 640, height: 360 }])(
    'los formatos clásicos conservan su proporción sin ampliar (%o)',
    (image) => {
      const classics = PRESETS.filter(({ ratio }) => ratio);
      expect(classics.length).toBeGreaterThan(5);
      for (const preset of classics) {
        const wanted = presetRatio(preset)!;
        const { size } = cropOutput(centeredCrop(image, wanted), image, presetSize(preset));
        expect(size.width).toBeLessThanOrEqual(image.width);
        expect(size.height).toBeLessThanOrEqual(image.height);
        // Como mucho se pierden 2 píxeles por lado, al redondear a pares.
        expect(Math.abs(size.width - (size.height * wanted.width) / wanted.height)).toBeLessThan(6);
      }
    },
  );

  it('al ajustar cabe la imagen entera sin ampliarla, con un límite de tamaño', () => {
    expect(fitSize({ width: 1920, height: 1080 }, { width: 4, height: 3 })).toEqual({ width: 1920, height: 1440 });
    expect(fitSize({ width: 1080, height: 1920 }, { width: 3, height: 4 })).toEqual({ width: 1440, height: 1920 });
    expect(fitSize({ width: 1920, height: 1080 }, { width: 3, height: 4 })).toEqual({ width: 1440, height: 1920 });
    expect(fitSize({ width: 640, height: 360 }, { width: 2, height: 3 })).toEqual({ width: 640, height: 960 });
    expect(fitSize({ width: 3840, height: 2160 }, { width: 2, height: 3 })).toEqual({ width: 2560, height: 3840 });
  });

  it('todos los formatos tienen dimensiones pares y un aviso con fuente', () => {
    for (const preset of PRESETS) {
      const size = presetSize(preset);
      if (size) expect([size.width % 2, size.height % 2]).toEqual([0, 0]);
      if (preset.limit) expect(preset.source && preset.verifiedAt).toBeTruthy();
    }
    expect(videoBitrate(story)).toBe(8_000_000);
  });
});
