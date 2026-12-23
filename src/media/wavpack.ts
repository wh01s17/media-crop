import type { BitDepth, MediaWarning } from '../domain/types';
import { MediaError } from './errors';

const CHUNK_BYTES = 1 << 20;
const HEADER_BYTES = 32;

export type WavpackHeader = { bitDepth: BitDepth; warnings: MediaWarning[] };

/** Lee los indicadores del primer bloque. Devuelve `null` si no es WavPack. */
export function parseWavpackHeader(bytes: Uint8Array): WavpackHeader | null {
  if (bytes.byteLength < HEADER_BYTES || String.fromCharCode(...bytes.subarray(0, 4)) !== 'wvpk') return null;
  const flags = new DataView(bytes.buffer, bytes.byteOffset).getUint32(24, true);
  const warnings: MediaWarning[] = [];
  if (flags & 0x8) warnings.push('HYBRID_LOSSY');
  if (flags & 0x80000000) return { bitDepth: 24, warnings: [...warnings, 'DSD_CONVERTED'] };
  if (flags & 0x80) return { bitDepth: 'float', warnings };
  const bits = ((flags & 0x3) + 1) * 8 - ((flags >> 13) & 0x1f);
  if (bits > 24) warnings.push('INT32_REDUCED');
  return { bitDepth: bits <= 16 ? 16 : 24, warnings };
}

export const readWavpackHeader = async (file: Blob) =>
  parseWavpackHeader(new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer()));

export type PcmChunk = { channelData: Float32Array[]; sampleRate: number; ratio: number };

/** Decodifica por bloques, sin cargar el archivo completo. */
export async function* decodeWavpack(file: Blob): AsyncGenerator<PcmChunk> {
  const { decoder } = await import('@audio/decode-wavpack');
  const instance = await decoder();
  try {
    for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
      const bytes = new Uint8Array(await file.slice(offset, offset + CHUNK_BYTES).arrayBuffer());
      const { channelData, sampleRate } = instance.decode(bytes);
      const ratio = Math.min(1, (offset + bytes.byteLength) / file.size);
      if (channelData[0]?.length) yield { channelData, sampleRate, ratio };
    }
  } catch (error) {
    throw new MediaError('UNSUPPORTED_FILE', error instanceof Error ? error.message : '');
  } finally {
    instance.free();
  }
}

export async function createWavpackEncoder(options: {
  sampleRate: number;
  channels: number;
  bitDepth: BitDepth;
}) {
  const { default: createEncoder } = await import('@audio/encode-wavpack');
  return createEncoder(options);
}
