import type { BitDepth, MediaWarning, TrackTags } from '../domain/types';
import { MediaError } from './errors';
import type { PcmChunk } from './temp-wav';

const CHUNK_BYTES = 1 << 20;
const HEADER_BYTES = 32;

/** Frecuencias que la cabecera guarda como índice; cualquier otra va en un bloque aparte. */
const SAMPLE_RATES = [
  6000, 8000, 9600, 11_025, 12_000, 16_000, 22_050, 24_000, 32_000, 44_100, 48_000, 64_000, 88_200, 96_000, 192_000,
];

export type WavpackHeader = {
  bitDepth: BitDepth;
  warnings: MediaWarning[];
  /** Falta si la cabecera no basta para saberla. */
  length?: { samples: number; sampleRate: number };
};

/** Lee los indicadores del primer bloque. Devuelve `null` si no es WavPack. */
export function parseWavpackHeader(bytes: Uint8Array): WavpackHeader | null {
  if (bytes.byteLength < HEADER_BYTES || String.fromCharCode(...bytes.subarray(0, 4)) !== 'wvpk') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const flags = view.getUint32(24, true);
  const warnings: MediaWarning[] = [];
  if (flags & 0x8) warnings.push('HYBRID_LOSSY');
  if (flags & 0x80000000) return { bitDepth: 24, warnings: [...warnings, 'DSD_CONVERTED'] };
  const low = view.getUint32(12, true);
  const sampleRate = SAMPLE_RATES[(flags >>> 23) & 0xf];
  // Con todos los bits a uno el total es desconocido. El byte 11 lleva los bits altos.
  const length = low !== 0xffffffff && sampleRate ? { samples: view.getUint8(11) * 2 ** 32 + low, sampleRate } : undefined;
  if (flags & 0x80) return { bitDepth: 'float', warnings, length };
  const bits = ((flags & 0x3) + 1) * 8 - ((flags >> 13) & 0x1f);
  if (bits > 24) warnings.push('INT32_REDUCED');
  return { bitDepth: bits <= 16 ? 16 : 24, warnings, length };
}

export const readWavpackHeader = async (file: Blob) =>
  parseWavpackHeader(new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer()));

/**
 * `@audio/decode-wavpack` no libera lo que ya ha leído y agota su memoria hacia los 30 MB.
 * Los bloques son independientes, así que basta con renovar el decodificador cada cierto tamaño.
 */
const DECODER_BYTES = 8 << 20;
/** Un silencio comprime tanto que pocos bytes pueden ocupar gigas ya decodificados. */
const GROUP_SAMPLES = 1 << 19;
const FINAL_BLOCK = 0x1000;

type BlockGroup = { bytes: Uint8Array<ArrayBuffer>; end: number };

/** Agrupa bloques completos sin separar los que forman un mismo tramo multicanal. */
async function* readBlocks(file: Blob): AsyncGenerator<BlockGroup> {
  let rest = new Uint8Array(0);
  for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
    const chunk = new Uint8Array(await file.slice(offset, offset + CHUNK_BYTES).arrayBuffer());
    const data = new Uint8Array(rest.length + chunk.length);
    data.set(rest);
    data.set(chunk, rest.length);
    const view = new DataView(data.buffer);
    const base = offset - rest.length;
    let groupStart = 0;
    let boundary = 0;
    let samples = 0;
    let position = 0;
    let ended = false;

    const take = (): BlockGroup => {
      const group = { bytes: data.slice(groupStart, boundary), end: base + boundary };
      groupStart = boundary;
      samples = 0;
      return group;
    };

    while (position + HEADER_BYTES <= data.length) {
      // Tras el último bloque suele haber etiquetas APEv2.
      if (view.getUint32(position, false) !== 0x7776706b) {
        ended = true;
        break;
      }
      const next = position + view.getUint32(position + 4, true) + 8;
      if (next > data.length) break;
      const blockSamples = view.getUint32(position + 20, true);
      const isFinal = blockSamples === 0 || (view.getUint32(position + 24, true) & FINAL_BLOCK) !== 0;
      position = next;
      if (!isFinal) continue;
      boundary = next;
      samples += blockSamples;
      if (samples >= GROUP_SAMPLES) yield take();
    }
    if (boundary > groupStart) yield take();
    if (ended) return;
    rest = data.slice(groupStart);
  }
}

/** Decodifica por bloques, sin cargar el archivo completo. */
export async function* decodeWavpack(file: Blob): AsyncGenerator<PcmChunk> {
  const { decoder } = await import('@audio/decode-wavpack');
  let instance = await decoder();
  let used = 0;
  let sampleRate = 0;
  try {
    for await (const { bytes, end } of readBlocks(file)) {
      if (used > 0 && used + bytes.length > DECODER_BYTES) {
        instance.free();
        instance = await decoder();
        used = 0;
      }
      used += bytes.length;
      const decoded = instance.decode(bytes);
      // Una frecuencia poco común puede constar solo en el primer bloque.
      sampleRate ||= decoded.sampleRate;
      if (decoded.channelData[0]?.length)
        yield { channelData: decoded.channelData, sampleRate, ratio: Math.min(1, end / file.size) };
    }
  } catch (error) {
    if (sampleRate) throw error;
    throw new MediaError('UNSUPPORTED_FILE', error instanceof Error ? error.message : '');
  } finally {
    instance.free();
  }
}

export async function createWavpackEncoder({ tags, ...options }: {
  sampleRate: number;
  channels: number;
  bitDepth: BitDepth;
  tags?: TrackTags;
}) {
  const { default: createEncoder } = await import('@audio/encode-wavpack');
  return createEncoder({
    ...options,
    meta: tags && {
      title: tags.title,
      artist: tags.artist,
      album: tags.album,
      albumartist: tags.albumArtist,
      genre: tags.genre,
      year: tags.date,
      disc: tags.disc,
      track: `${tags.trackNumber}/${tags.tracksTotal}`,
    },
  });
}
