import { describe, expect, it } from 'vitest';
import { centeredCrop, cropToPixels, toEven } from '../../src/domain/crop';
import { estimateBytes } from '../../src/domain/estimate';
import { formatTime, parseTime } from '../../src/domain/time';
import { isValidTrim, trimToFrames } from '../../src/domain/trim';
import { panView, zoomView } from '../../src/domain/view';
import { parseWavpackHeader } from '../../src/media/wavpack';

const story = { width: 1080, height: 1920 };

describe('recorte de imagen', () => {
  it('centra un marco vertical en un video horizontal', () => {
    const source = { width: 1920, height: 1080 };
    expect(cropToPixels(centeredCrop(source, story), source)).toEqual({ left: 656, top: 0, width: 608, height: 1080 });
  });

  it('usa toda la imagen si la proporción ya coincide', () => {
    expect(centeredCrop({ width: 720, height: 1280 }, story)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it('no se sale de la imagen', () => {
    const pixels = cropToPixels({ x: 0.9, y: 0.9, width: 0.5, height: 0.5 }, { width: 100, height: 100 });
    expect(pixels).toEqual({ left: 50, top: 50, width: 50, height: 50 });
  });

  it('redondea a dimensiones pares', () => {
    expect([toEven(607.5), toEven(1), toEven(1080)]).toEqual([608, 2, 1080]);
  });
});

describe('inicio y fin', () => {
  it('valida los límites', () => {
    expect(isValidTrim({ start: 0, end: 10 }, 10)).toBe(true);
    expect(isValidTrim({ start: 5, end: 5 }, 10)).toBe(false);
    expect(isValidTrim({ start: -1, end: 5 }, 10)).toBe(false);
    expect(isValidTrim({ start: 0, end: 11 }, 10)).toBe(false);
    expect(isValidTrim({ start: NaN, end: 5 }, 10)).toBe(false);
  });

  it('convierte a muestras enteras', () => {
    expect(trimToFrames({ start: 1.5, end: 2 }, 44_100)).toEqual({ start: 66_150, end: 88_200 });
  });
});

it('estima el tamaño de la salida', () => {
  const trim = { start: 0, end: 60 };
  const audio = { sampleRate: 44_100, channels: 2, bitDepth: 16 } as const;
  expect(estimateBytes({ kind: 'audio', trim, format: 'wav' }, audio)).toBe(10_584_000);
  const crop = { x: 0, y: 0, width: 1, height: 1 };
  const video = { kind: 'video', trim, crop, size: story, videoBitrate: 8e6, audioBitrate: 128e3 } as const;
  expect(estimateBytes(video)).toBe(60_960_000);
});

describe('cabecera de WavPack', () => {
  const header = (flags: number) => {
    const bytes = new Uint8Array(32);
    bytes.set([0x77, 0x76, 0x70, 0x6b]);
    new DataView(bytes.buffer).setUint32(24, flags >>> 0, true);
    return bytes;
  };

  it.each([
    [0x1, 16, []],
    [0x2, 24, []],
    [0x3, 24, ['INT32_REDUCED']],
    [0x83, 'float', []],
    [0x9, 16, ['HYBRID_LOSSY']],
    [0x80000000, 24, ['DSD_CONVERTED']],
  ])('interpreta los indicadores %s', (flags, bitDepth, warnings) => {
    expect(parseWavpackHeader(header(flags))).toMatchObject({ bitDepth, warnings });
  });

  it('lee la duración solo si la cabecera la conoce', () => {
    const withTotal = (flags: number, low: number, high = 0) => {
      const bytes = header(flags);
      new DataView(bytes.buffer).setUint32(12, low, true);
      bytes[11] = high;
      return parseWavpackHeader(bytes)!.length;
    };
    const rate = (index: number) => (index << 23) | 0x1;
    expect(withTotal(rate(9), 441_000)).toEqual({ samples: 441_000, sampleRate: 44_100 });
    expect(withTotal(rate(13), 5, 1)).toEqual({ samples: 2 ** 32 + 5, sampleRate: 96_000 });
    expect(withTotal(rate(9), 0xffffffff)).toBeUndefined();
    expect(withTotal(rate(15), 441_000)).toBeUndefined();
  });

  it('rechaza otros archivos', () => {
    expect(parseWavpackHeader(new Uint8Array(32))).toBeNull();
    expect(parseWavpackHeader(new Uint8Array(3))).toBeNull();
  });
});

describe('tiempos', () => {
  it('da formato', () => {
    expect(formatTime(83.5)).toBe('1:23.500');
    expect(formatTime(3723.0004)).toBe('1:02:03.000');
    expect(formatTime(59.9996)).toBe('1:00.000');
    expect(formatTime(5, 0)).toBe('0:05');
  });

  it('interpreta lo que se escribe', () => {
    expect(['1.2345', '1:23,5', '1:02:03', ' 90 '].map(parseTime)).toEqual([1.2345, 83.5, 3723, 90]);
    expect(['', 'abc', '1:2:3:4', '-5', '1.5:20'].map(parseTime)).toEqual([null, null, null, null, null]);
  });
});

describe('vista de la línea de tiempo', () => {
  it('acerca sin mover el punto de referencia', () => {
    expect(zoomView({ start: 0, end: 100 }, 0.5, 20, 100)).toEqual({ start: 10, end: 60 });
  });

  it('no sale del archivo', () => {
    expect(zoomView({ start: 50, end: 100 }, 10, 60, 100)).toEqual({ start: 0, end: 100 });
    expect(panView({ start: 80, end: 90 }, 50, 100)).toEqual({ start: 90, end: 100 });
  });
});
