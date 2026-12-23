import { describe, expect, it } from 'vitest';
import { convertSegment, decodeDsd, defaultDsdRate, dsdOutputRates, readDsdHeader } from '../../src/media/dsd';
import { createDsdConverter } from '../../src/media/dsd-filter';
import { DSD64, dff, dsf, modulate, tone } from '../fixtures/dsd.mjs';

// Una duración que no completa el último bloque del DSF.
const bits = DSD64 / 2 + 1000;
const signals = [tone(1000, 0.5), tone(440, 0.25)];
const planes = signals.map((signal) => modulate(signal, bits));

async function convert(file: Blob, rate: number) {
  const header = (await readDsdHeader(file))!;
  const channels: number[][] = [[], []];
  for await (const { channelData } of decodeDsd(file, header, rate))
    channelData.forEach((plane, channel) => channels[channel]!.push(...plane));
  return channels;
}

describe('conversión de DSD', () => {
  it.each([
    ['DSF', new Blob([dsf(planes, bits)])],
    ['DFF', new Blob([dff(planes)])],
  ])('lee la cabecera de %s', async (container, file) => {
    expect(await readDsdHeader(file)).toMatchObject({ container, rate: DSD64, channels: 2, bits });
  });

  for (const [name, file] of [
    ['DSF', new Blob([dsf(planes, bits)])],
    ['DFF', new Blob([dff(planes)])],
  ] as const) {
    it.each(dsdOutputRates(DSD64))(`${name} a %i Hz queda alineado, sin clics y con su nivel`, async (rate) => {
      const channels = await convert(file, rate);
      channels.forEach((samples, channel) => {
        expect(samples).toHaveLength(Math.floor((bits * rate) / DSD64));
        // Fuera de los extremos, donde el tono empieza y acaba de golpe.
        const edge = Math.ceil(rate * 0.002);
        let error = 0;
        for (let i = edge; i < samples.length - edge; i++)
          error = Math.max(error, Math.abs(samples[i]! - signals[channel]!(i / rate)));
        expect(error).toBeLessThan(0.02);
        const loudest = samples.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);
        expect(loudest).toBeLessThan(channel === 0 ? 0.52 : 0.27);
      });
    });
  }

  it.each([16, 32, 64])('reduciendo entre %i conserva lo audible y no deja pasar ultrasonidos', (ratio) => {
    const rate = DSD64 / ratio;
    // Sin el ruido del modulador: se mide la respuesta del filtro a un impulso en cada bit.
    const response = (frequency: number) => {
      let [re, im] = [0, 0];
      for (let bit = 0; bit < ratio; bit++) {
        const bytes = new Uint8Array(8192).fill(0x69);
        const base = createDsdConverter(ratio, false)(bytes);
        const at = 4096 * 8 + bit;
        bytes[at >> 3]! ^= 0x80 >> (at & 7);
        const sign = bytes[at >> 3]! & (0x80 >> (at & 7)) ? 0.5 : -0.5;
        createDsdConverter(ratio, false)(bytes).forEach((value, i) => {
          const phase = (2 * Math.PI * frequency * (i * ratio - at)) / DSD64;
          re += sign * (value - base[i]!) * Math.cos(phase);
          im += sign * (value - base[i]!) * Math.sin(phase);
        });
      }
      return 20 * Math.log10(Math.hypot(re, im));
    };
    for (const part of [0.01, 0.2, 0.4, 0.449]) expect(Math.abs(response(part * rate))).toBeLessThan(0.01);
    for (const part of [0.551, 0.7, 1, 1.6, 2.3, 3.7, 7.9]) expect(response(part * rate)).toBeLessThan(-100);
  });

  it('convierte igual por tramos que de una vez', async () => {
    const file = new Blob([dsf(planes, bits)]);
    const header = (await readDsdHeader(file))!;
    const segment = (start: number, end: number) => convertSegment({ file, header, sampleRate: 88_200, start, end });
    const [whole] = await segment(0, header.dataSize);
    const middle = header.group * 9;
    const [first] = await segment(0, middle);
    const [second] = await segment(middle, header.dataSize);
    expect([...first!, ...second!]).toEqual([...whole!]);
  });

  it('elige frecuencias razonables', () => {
    expect(dsdOutputRates(DSD64)).toEqual([44_100, 88_200, 176_400]);
    expect([DSD64, DSD64 * 2, DSD64 * 4, DSD64 * 8].map(defaultDsdRate)).toEqual([88_200, 88_200, 176_400, 352_800]);
    expect(defaultDsdRate(3_072_000)).toBe(96_000);
  });

  it('explica que DST no se admite y descarta otros archivos', async () => {
    await expect(readDsdHeader(new Blob([dff(planes, 'DST ')]))).rejects.toMatchObject({ code: 'UNSUPPORTED_CODEC' });
    expect(await readDsdHeader(new Blob(['RIFF1234WAVEfmt 1234']))).toBeNull();
  });
});
