import { describe, expect, it } from 'vitest';
import { createWavpackEncoder, decodeWavpack } from '../../src/media/wavpack';

const RATE = 44_100;

/** Codifica por partes y devuelve el archivo junto con una huella de sus muestras. */
async function encode(seconds: number, sample: () => number) {
  const encoder = await createWavpackEncoder({ sampleRate: RATE, channels: 2, bitDepth: 16 });
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let hash = 0;
  for (let second = 0; second < seconds; second++) {
    const planes = [new Float32Array(RATE), new Float32Array(RATE)];
    for (let i = 0; i < RATE; i++) {
      for (const plane of planes) {
        const value = sample();
        plane[i] = value / 32_768;
        hash = (Math.imul(hash, 31) + value) | 0;
      }
    }
    parts.push(new Uint8Array(encoder.encode(planes)));
  }
  parts.push(new Uint8Array(encoder.flush()));
  return { file: new Blob(parts), hash };
}

async function decode(file: Blob) {
  let frames = 0;
  let hash = 0;
  for await (const { channelData } of decodeWavpack(file)) {
    const [left, right] = channelData as [Float32Array, Float32Array];
    for (let i = 0; i < left.length; i++) {
      hash = (Math.imul(hash, 31) + left[i]! * 32_768) | 0;
      hash = (Math.imul(hash, 31) + right[i]! * 32_768) | 0;
    }
    frames += left.length;
  }
  return { frames, hash };
}

describe('archivos WavPack largos', () => {
  it('decodifica más de 80 MB sin agotar la memoria ni alterar muestras', { timeout: 60_000 }, async () => {
    let seed = 1;
    const noise = () => ((seed = (Math.imul(seed, 1_103_515_245) + 12_345) | 0) >> 16);
    const { file, hash } = await encode(500, noise);
    expect(file.size).toBeGreaterThan(80_000_000);
    expect(await decode(file)).toEqual({ frames: 500 * RATE, hash });
  });

  it('decodifica una hora de silencio, que apenas ocupa espacio', { timeout: 60_000 }, async () => {
    const { file } = await encode(3600, () => 0);
    expect(await decode(file)).toEqual({ frames: 3600 * RATE, hash: 0 });
  });
});
