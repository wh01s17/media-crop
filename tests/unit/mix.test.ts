import type { AudioSample } from 'mediabunny';
import { describe, expect, it } from 'vitest';
import { isUntouched, laneTime, softClip, type Lane } from '../../src/domain/mix';
import { MIX_RATE, StereoReader } from '../../src/media/resample';

/** Pista simulada, en bloques de tamaño irregular como los de un códec. */
async function* tone(rate: number, frequency: number, channels = 2, seconds = 1, first = 0) {
  const total = rate * seconds;
  for (let start = first; start < total; start += 1152) {
    const frames = Math.min(1152, total - start);
    yield {
      timestamp: start / rate,
      numberOfFrames: frames,
      numberOfChannels: channels,
      copyTo(target: Float32Array, { planeIndex }: { planeIndex: number }) {
        for (let i = 0; i < frames; i++)
          target[i] = planeIndex > 1 ? 0 : 0.5 * Math.sin((2 * Math.PI * frequency * (start + i)) / rate);
      },
      [Symbol.dispose]() {},
    } as unknown as AudioSample;
  }
}

describe('conversión a estéreo de 48 kHz', () => {
  it.each([
    [44_100, 1000],
    [44_100, 15_000],
    [48_000, 1000],
    [96_000, 1000],
    [22_050, 5000],
  ])('de %i Hz conserva un tono de %i Hz, también entre bloques', async (rate, frequency) => {
    const reader = new StereoReader(tone(rate, frequency), rate);
    const begin = 0.1003;
    let error = 0;
    for (let block = 0; block < 10; block++) {
      const time = begin + (block * 3333) / MIX_RATE;
      const [left, right] = await reader.read(time, 3333);
      left.forEach((value, i) => {
        const expected = 0.5 * Math.sin(2 * Math.PI * frequency * (time + i / MIX_RATE));
        error = Math.max(error, Math.abs(value - expected), Math.abs(right[i]! - expected));
      });
    }
    expect(20 * Math.log10(error / 0.5)).toBeLessThan(-70);
  });

  it('elimina lo que no cabe en 48 kHz', async () => {
    const [left] = await new StereoReader(tone(96_000, 30_000), 96_000).read(0.2, 4800);
    expect(Math.max(...left.map(Math.abs))).toBeLessThan(0.0005);
  });

  it('rellena con silencio antes del principio y después del final', async () => {
    const reader = new StereoReader(tone(48_000, 1000, 1, 1, 4800), 48_000);
    expect((await reader.read(0, 4800))[0].every((value) => value === 0)).toBe(true);
    expect((await reader.read(0.1, 4800))[1].some((value) => value > 0.4)).toBe(true);
    expect((await reader.read(1.5, 4800))[0].every((value) => value === 0)).toBe(true);
  });
});

describe('mezcla', () => {
  it('limita la suma sin tocar los niveles normales', () => {
    expect([0, 0.5, -0.8].map(softClip)).toEqual([0, 0.5, -0.8]);
    for (const value of [0.9, 1, 1.5, 4]) {
      expect(softClip(value)).toBeLessThanOrEqual(1);
      expect(softClip(-value)).toBe(-softClip(value));
    }
    expect(softClip(1.2)).toBeGreaterThan(softClip(1));
  });

  it('sitúa el audio añadido dentro del corte', () => {
    const lane = { at: 2, from: 10, duration: 15 };
    expect([1.9, 2, 4, 6.9, 7].map((time) => laneTime(lane, time))).toEqual([null, 10, 12, expect.closeTo(14.9), null]);
  });

  it('reconoce cuándo no hace falta mezclar', () => {
    const main = { enabled: true, volume: 1, canPreview: true } as Lane;
    const second = { ...main, enabled: false, canPreview: false };
    const music = { ...main, file: new File([], 'a.mp3') };
    expect(isUntouched([])).toBe(true);
    expect(isUntouched([main, second])).toBe(true);
    expect(isUntouched([main, { ...music, enabled: false }])).toBe(true);
    expect(isUntouched([main, music])).toBe(false);
    expect(isUntouched([{ ...main, enabled: false }])).toBe(false);
    expect(isUntouched([{ ...main, volume: 0.5 }])).toBe(false);
    expect(isUntouched([main, { ...second, enabled: true }])).toBe(false);
  });
});
