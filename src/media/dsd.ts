import { createDsdConverter, DSD_SILENCE } from './dsd-filter';
import { MediaError } from './errors';
import type { PcmChunk } from './temp-wav';

const CHUNK_BYTES = 1 << 20;
const CONTEXT_BYTES = 4096;
const RATIOS = [64, 32, 16];
const MAX_RATE = 192_000;
const PREFERRED_RATE = 96_000;

export type DsdHeader = {
  container: 'DSF' | 'DFF';
  rate: number;
  channels: number;
  /** Bits por canal. */
  bits: number;
  dataStart: number;
  /** Bytes de audio que contiene el archivo, con todos los canales. */
  dataSize: number;
  /** Unidad mínima de lectura: un bloque por canal en DSF, un byte por canal en DFF. */
  group: number;
  /** Orden de los bits dentro de cada byte. */
  lsbFirst: boolean;
};

const ascii = (view: DataView, offset: number) =>
  String.fromCharCode(...[0, 1, 2, 3].map((i) => view.getUint8(offset + i)));

const read = async (file: Blob, start: number, length: number) =>
  new DataView(await file.slice(start, start + length).arrayBuffer());

/** Devuelve `null` si no es DSD. */
export async function readDsdHeader(file: Blob): Promise<DsdHeader | null> {
  const magic = await read(file, 0, 16);
  if (magic.byteLength < 16) return null;
  if (ascii(magic, 0) === 'DSD ') return readDsf(file);
  if (ascii(magic, 0) === 'FRM8' && ascii(magic, 12) === 'DSD ') return readDff(file);
  return null;
}

async function readDsf(file: Blob): Promise<DsdHeader> {
  const view = await read(file, 0, 92);
  if (view.byteLength < 92 || ascii(view, 28) !== 'fmt ') throw new MediaError('UNSUPPORTED_FILE');
  const dataStart = 28 + Number(view.getBigUint64(32, true)) + 12;
  const channels = view.getUint32(52, true);
  const group = view.getUint32(72, true) * channels;
  const available = Math.floor((file.size - dataStart) / group) * group;
  const data = await read(file, dataStart - 12, 12);
  if (!group || data.byteLength < 12 || ascii(data, 0) !== 'data') throw new MediaError('UNSUPPORTED_FILE');
  const dataSize = Math.min(available, Number(data.getBigUint64(4, true)) - 12);
  const stored = (dataSize / channels) * 8;
  return {
    container: 'DSF',
    rate: view.getUint32(56, true),
    channels,
    bits: Math.min(stored, Number(view.getBigUint64(64, true)) || stored),
    dataStart,
    dataSize,
    group,
    lsbFirst: view.getUint32(60, true) === 1,
  };
}

async function readDff(file: Blob): Promise<DsdHeader> {
  let rate = 0;
  let channels = 0;
  // Dentro de PROP los fragmentos se recorren igual que en el nivel superior.
  for (let offset = 16; offset + 12 <= file.size; ) {
    const chunk = await read(file, offset, 18);
    const id = ascii(chunk, 0);
    const size = Number(chunk.getBigUint64(4, false));
    const body = offset + 12;
    if (id === 'PROP') {
      offset = body + 4;
      continue;
    }
    if (id === 'FS  ') rate = chunk.getUint32(12, false);
    else if (id === 'CHNL') channels = chunk.getUint16(12, false);
    else if (id === 'DST ' || (id === 'CMPR' && ascii(chunk, 12) !== 'DSD '))
      throw new MediaError('UNSUPPORTED_CODEC', 'El archivo usa la compresión DST de los SACD.');
    else if (id === 'DSD ') {
      if (!rate || !channels) break;
      const dataSize = Math.floor(Math.min(size, file.size - body) / channels) * channels;
      return {
        container: 'DFF',
        rate,
        channels,
        bits: (dataSize / channels) * 8,
        dataStart: body,
        dataSize,
        group: channels,
        lsbFirst: false,
      };
    }
    offset = body + size + (size & 1);
  }
  throw new MediaError('UNSUPPORTED_FILE');
}

/** Frecuencias de salida posibles, de menor a mayor. */
export function dsdOutputRates(rate: number): number[] {
  const rates = RATIOS.map((ratio) => rate / ratio);
  const usual = rates.filter((value) => value <= MAX_RATE);
  return usual.length > 0 ? usual : rates.slice(0, 1);
}

/** 88,2 o 96 kHz; si el DSD es de más resolución, la menor disponible. */
export const defaultDsdRate = (rate: number) =>
  dsdOutputRates(rate).findLast((value) => value <= PREFERRED_RATE) ?? dsdOutputRates(rate)[0]!;

/** Bytes de un canal dentro de un tramo de grupos completos. */
function channelBytes(bytes: Uint8Array, channel: number, { channels, group }: DsdHeader) {
  const block = group / channels;
  const plane = new Uint8Array(bytes.length / channels);
  if (block === 1) {
    for (let i = 0, from = channel; i < plane.length; i++, from += channels) plane[i] = bytes[from]!;
    return plane;
  }
  for (let to = 0, from = channel * block; to < plane.length; to += block, from += group)
    plane.set(bytes.subarray(from, from + block), to);
  return plane;
}

export type DsdSegment = { file: Blob; header: DsdHeader; sampleRate: number; start: number; end: number };

/** Lectura extra a cada lado, de sobra para los filtros. Múltiplo del grupo y de 8 bytes por canal. */
const contextBytes = ({ group, channels }: DsdHeader) => Math.ceil((CONTEXT_BYTES * channels) / (group * 8)) * group * 8;

/**
 * Convierte un tramo sin depender de los demás: lee también su entorno, y lo que cae fuera
 * del archivo cuenta como silencio. Así se pueden repartir los tramos entre varios workers.
 */
export async function convertSegment({ file, header, sampleRate, start, end }: DsdSegment): Promise<Float32Array[]> {
  const { channels, dataStart, dataSize, lsbFirst } = header;
  const ratio = header.rate / sampleRate;
  const context = contextBytes(header);
  const from = Math.max(0, start - context);
  const to = Math.min(dataSize, end + context);
  const bytes = new Uint8Array(await file.slice(dataStart + from, dataStart + to).arrayBuffer());
  if (to === dataSize) silenceTail(bytes, header);

  const samples = (size: number) => Math.floor(((size / channels) * 8) / ratio);
  return Array.from({ length: channels }, (_, channel) => {
    const plane = new Uint8Array((to - from) / channels + CONTEXT_BYTES).fill(DSD_SILENCE);
    plane.set(channelBytes(bytes, channel, header));
    const converted = createDsdConverter(ratio, lsbFirst)(plane);
    const first = samples(start - from);
    return new Float32Array(converted.subarray(first, first + samples(end - start)));
  });
}

type SegmentConverter = { parallel: number; convert: (segment: DsdSegment) => Promise<Float32Array[]> };

/** Convierte DSD a PCM por partes, en orden, a una de las frecuencias de `dsdOutputRates`. */
export async function* decodeDsd(
  file: Blob,
  header: DsdHeader,
  sampleRate: number,
  { parallel, convert }: SegmentConverter = { parallel: 1, convert: convertSegment },
): AsyncGenerator<PcmChunk> {
  const { bits, dataSize, group } = header;
  const step = Math.max(1, Math.floor(CHUNK_BYTES / (group * 8))) * group * 8;
  const pending: { end: number; planes: Promise<Float32Array[]> }[] = [];
  let remaining = Math.floor((bits * sampleRate) / header.rate);
  let offset = 0;

  while (offset < dataSize || pending.length > 0) {
    while (offset < dataSize && pending.length < parallel) {
      const end = Math.min(dataSize, offset + step);
      const planes = convert({ file, header, sampleRate, start: offset, end });
      // Si falla uno, los que quedan en cola no deben avisar por su cuenta.
      planes.catch(() => {});
      pending.push({ end, planes });
      offset = end;
    }
    const { end, planes } = pending.shift()!;
    const channelData = (await planes).map((plane) => plane.subarray(0, remaining));
    const length = channelData[0]!.length;
    remaining -= length;
    if (length > 0) yield { channelData, sampleRate, ratio: end / dataSize };
  }
}

/** El último bloque de un DSF se rellena con ceros, que el filtro oiría como un clic. */
function silenceTail(bytes: Uint8Array, { bits, channels, dataSize, group }: DsdHeader) {
  const block = group / channels;
  const unused = dataSize / channels - Math.ceil(bits / 8);
  if (unused <= 0 || unused >= block) return;
  for (let end = bytes.length; end > bytes.length - group; end -= block) bytes.fill(DSD_SILENCE, end - unused, end);
}
