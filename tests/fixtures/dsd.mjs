// Crea archivos DSF y DFF cortos: ffmpeg los lee, pero no los escribe.
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DSD64 = 2_822_400;
const BLOCK = 4096;

/** Modulador sigma-delta de segundo orden. Un byte por cada 8 bits, el primero en el bit alto. */
export function modulate(signal, bits) {
  const bytes = new Uint8Array(Math.ceil(bits / 8));
  let first = 0;
  let second = 0;
  let output = 0;
  for (let i = 0; i < bits; i++) {
    first += signal(i / DSD64) - output;
    second += first - output;
    output = second >= 0 ? 1 : -1;
    if (output > 0) bytes[i >> 3] |= 0x80 >> (i & 7);
  }
  return bytes;
}

const reverse = (byte) => {
  let result = 0;
  for (let bit = 0; bit < 8; bit++) if (byte & (1 << bit)) result |= 0x80 >> bit;
  return result;
};

export function dsf(planes, bits) {
  const blocks = Math.ceil(planes[0].length / BLOCK);
  const size = blocks * BLOCK * planes.length;
  const file = Buffer.alloc(92 + size);
  file.write('DSD ', 0);
  file.writeBigUInt64LE(28n, 4);
  file.writeBigUInt64LE(BigInt(file.length), 12);
  file.write('fmt ', 28);
  file.writeBigUInt64LE(52n, 32);
  [1, 0, planes.length, planes.length, DSD64, 1].forEach((value, i) => file.writeUInt32LE(value, 40 + i * 4));
  file.writeBigUInt64LE(BigInt(bits), 64);
  file.writeUInt32LE(BLOCK, 72);
  file.write('data', 80);
  file.writeBigUInt64LE(BigInt(size + 12), 84);
  planes.forEach((plane, channel) =>
    plane.forEach((byte, i) => {
      file[92 + (Math.floor(i / BLOCK) * planes.length + channel) * BLOCK + (i % BLOCK)] = reverse(byte);
    }),
  );
  return file;
}

export function dff(planes, compression = 'DSD ') {
  const chunk = (id, ...parts) => {
    const body = Buffer.concat(parts);
    const head = Buffer.alloc(12);
    head.write(id, 0);
    head.writeBigUInt64BE(BigInt(body.length), 4);
    return Buffer.concat([head, body, Buffer.alloc(body.length & 1)]);
  };
  const rate = Buffer.alloc(4);
  rate.writeUInt32BE(DSD64);
  const count = Buffer.alloc(2);
  count.writeUInt16BE(planes.length);
  const name = 'not compressed';
  const data = Buffer.alloc(planes[0].length * planes.length);
  planes.forEach((plane, channel) => plane.forEach((byte, i) => (data[i * planes.length + channel] = byte)));
  return chunk(
    'FRM8',
    Buffer.from('DSD '),
    chunk('FVER', Buffer.from([1, 5, 0, 0])),
    chunk(
      'PROP',
      Buffer.from('SND '),
      chunk('FS  ', rate),
      chunk('CHNL', count, Buffer.from('SLFTSRGT')),
      chunk('CMPR', Buffer.from(compression), Buffer.from([name.length]), Buffer.from(name)),
    ),
    chunk('DSD ', data),
  );
}

export const tone = (frequency, amplitude) => (time) => amplitude * Math.sin(2 * Math.PI * frequency * time);

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const bits = 6 * DSD64 + 1000;
  const planes = [modulate(tone(1000, 0.5), bits), modulate(tone(440, 0.25), bits)];
  writeFileSync('tono.dsf', dsf(planes, bits));
  writeFileSync('tono.dff', dff(planes));
  writeFileSync('dst.dff', dff(planes.map((plane) => plane.subarray(0, 1000)), 'DST '));
  // Una onda cuadrada a tope rebasa el máximo de PCM al filtrarla.
  const square = modulate((time) => (Math.floor(time * 400) % 2 ? -1 : 1), DSD64);
  writeFileSync('fuerte.dsf', dsf([square, square], DSD64));
}
