import { describe, expect, it } from 'vitest';
import { addCut, addCutNear, cutsEvery, moveCut, PART_LENGTHS, partFileNames, partJob, splitAt } from '../../src/domain/parts';
import { PRESETS } from '../../src/domain/presets';
import type { VideoJob } from '../../src/domain/types';

describe('dividir en partes', () => {
  const trim = { start: 0, end: 270 };

  it('un video de 4:30 queda en 5 stories', () => {
    const parts = splitAt(trim, cutsEvery(trim, 60));
    expect(parts.map(({ start, end }) => end - start)).toEqual([60, 60, 60, 60, 30]);
  });

  it('no crea partes vacías ni restos inapreciables', () => {
    expect(cutsEvery({ start: 10, end: 130 }, 60)).toEqual([70]);
    expect(cutsEvery({ start: 0, end: 120.03 }, 60)).toEqual([60]);
    expect(cutsEvery({ start: 0, end: 59 }, 60)).toEqual([]);
    expect(cutsEvery({ start: 0, end: 36_000 }, 1).length).toBeLessThan(200);
  });

  it('añade, mueve y limita los cortes libres', () => {
    expect(addCut([50], 20, trim)).toEqual([20, 50]);
    expect(addCut([50], 50.05, trim)).toEqual([50]);
    expect(addCut([], 300, trim)).toEqual([]);
    expect(moveCut([20, 50], 0, 80, trim)[0]).toBeCloseTo(49.9);
    expect(moveCut([20, 50], 1, 999, trim)[1]).toBeCloseTo(269.9);
    expect(splitAt({ start: 30, end: 60 }, [20, 50])).toEqual([{ start: 30, end: 50 }, { start: 50, end: 60 }]);
  });

  it('siempre encuentra dónde añadir un corte', () => {
    const short = { start: 1.699, end: 3.803 };
    expect(addCutNear([], 0, short)).toEqual([expect.closeTo(2.751)]);
    expect(addCutNear([], 2, short)).toEqual([2]);
    expect(addCutNear([100], 100, trim)).toEqual([100, 185]);
  });

  it('cada parte lleva su trozo de los audios añadidos', () => {
    const lane = { file: new File([], 'a.mp3'), track: 1, volume: 1, at: 10, from: 5, to: 100, name: 'a' };
    const own = { track: 1, volume: 1, at: 0, from: 0, to: 270, name: 'v' };
    const job = { kind: 'video', trim: { start: 3, end: 273 }, mix: { lanes: [lane, own], separate: false } } as unknown as VideoJob;
    const lanes = (start: number) => partJob(job, { start, end: start + 5 }).mix!.lanes;
    expect(lanes(8)[0]).toMatchObject({ at: 5, from: 5 });
    expect(lanes(63)[0]).toMatchObject({ at: 0, from: 55, to: 100 });
    expect(lanes(63)[1]).toMatchObject({ at: 0, from: 0 });
  });

  it('ordena los nombres aunque haya muchas partes', () => {
    expect(partFileNames('Mi: video.mov', 2)).toEqual({
      folder: 'Mi - video - partes',
      files: ['Mi - video - parte 01.mp4', 'Mi - video - parte 02.mp4'],
    });
    expect(partFileNames('a.mp4', 120).files[0]).toBe('a - parte 001.mp4');
  });

  it('cada formato con límite se puede dividir por su duración', () => {
    for (const { id, limit } of PRESETS) {
      if (limit) expect(PART_LENGTHS.find((length) => length.id === id)?.seconds).toBe(limit.seconds);
    }
  });
});
