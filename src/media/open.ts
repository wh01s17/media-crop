import { ALL_FORMATS, BlobSource, Input, type InputAudioTrack } from 'mediabunny';
import type { BitDepth, MediaInfo, MediaWarning } from '../domain/types';
import { decodeDsd, defaultDsdRate, dsdOutputRates, readDsdHeader, type DsdHeader } from './dsd';
import { createDsdPool } from './dsd-pool';
import { MediaError } from './errors';
import { removeTemp } from './target';
import { pcmToWav } from './temp-wav';
import { decodeWavpack, readWavpackHeader } from './wavpack';

export type OpenedMedia = { input: Input; info: MediaInfo; preview?: File };

export type OpenOptions = {
  onProgress: (ratio: number) => void;
  signal: AbortSignal;
  /** Frecuencia de salida, solo para DSD. */
  sampleRate?: number;
};

export async function openMedia(file: File, options: OpenOptions): Promise<OpenedMedia> {
  const dsd = await readDsdHeader(file);
  if (dsd) return openDsd(file, dsd, options);

  const wavpack = await readWavpackHeader(file);
  if (!wavpack) return probe(file, []);
  const { file: preview } = await pcmToWav(decodeWavpack(file), { ...options, bitDepth: wavpack.bitDepth });
  const media = await probe(preview, wavpack.warnings);
  return { ...media, info: { ...media.info, container: 'WavPack' }, preview };
}

/** Como `openMedia`, pero evita convertir WV y DSD si la cabecera ya da la duración. */
export async function inspectMedia(file: File, options: OpenOptions): Promise<MediaInfo> {
  const dsd = await readDsdHeader(file);
  if (dsd) {
    const { sampleRate, rates, totalFrames } = dsdOutput(dsd, options.sampleRate);
    return {
      container: dsd.container,
      duration: totalFrames / sampleRate,
      dsd: { rate: dsd.rate, outputRates: rates },
      audio: { ...CONVERTED, sampleRate, channels: dsd.channels, bitDepth: 24 },
      warnings: ['DSD_CONVERTED'],
    };
  }
  const wavpack = await readWavpackHeader(file);
  if (wavpack?.length) {
    const { bitDepth, warnings, length } = wavpack;
    return {
      container: 'WavPack',
      duration: length.samples / length.sampleRate,
      audio: { ...CONVERTED, sampleRate: length.sampleRate, channels: 2, bitDepth },
      warnings,
    };
  }
  const { input, info, preview } = await openMedia(file, options);
  input.dispose();
  if (preview) await removeTemp(preview.name);
  return info;
}

const CONVERTED = { codec: null, canDecode: true, lossless: true, gain: 1 };

function dsdOutput(header: DsdHeader, wanted?: number) {
  const rates = dsdOutputRates(header.rate);
  const sampleRate = rates.find((rate) => rate === wanted) ?? defaultDsdRate(header.rate);
  return { rates, sampleRate, totalFrames: Math.floor((header.bits * sampleRate) / header.rate) };
}

async function openDsd(file: File, header: DsdHeader, options: OpenOptions): Promise<OpenedMedia> {
  const { rates, sampleRate, totalFrames } = dsdOutput(header, options.sampleRate);

  const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
  if (totalFrames * header.channels * 4 > quota - usage) throw new MediaError('DISK_FULL');

  const pool = createDsdPool();
  // En coma flotante: DSD puede superar el máximo de un WAV de enteros.
  const { file: preview, peak } = await pcmToWav(decodeDsd(file, header, sampleRate, pool), {
    ...options,
    bitDepth: 'float',
    totalFrames,
  }).finally(pool.close);
  const { input, info } = await probe(preview, ['DSD_CONVERTED']);
  return {
    input,
    preview,
    info: {
      ...info,
      container: header.container,
      dsd: { rate: header.rate, outputRates: rates },
      audio: info.audio && { ...info.audio, bitDepth: 24, gain: peak > 1 ? 1 / peak : 1 },
    },
  };
}

async function probe(file: File, warnings: MediaWarning[]): Promise<OpenedMedia> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const [format, video, audio, duration] = await Promise.all([
      input.getFormat(),
      input.getPrimaryVideoTrack(),
      input.getPrimaryAudioTrack(),
      input.computeDuration(),
    ]);
    if (!video && !audio) throw new MediaError('UNSUPPORTED_FILE');

    const info: MediaInfo = { container: format.name, duration, warnings };
    if (video) {
      info.video = {
        width: await video.getDisplayWidth(),
        height: await video.getDisplayHeight(),
        codec: await video.getCodec(),
        canDecode: await video.canDecode(),
      };
    }
    if (video) {
      const tracks = await input.getAudioTracks();
      info.audioTracks = await Promise.all(
        tracks.map(async (track) => ({
          number: track.number,
          name: (await track.getName()) ?? '',
          language: await track.getLanguageCode(),
          primary: track.id === audio?.id,
          canDecode: await track.canDecode(),
        })),
      );
    }
    if (audio) {
      const codec = await audio.getCodec();
      info.audio = {
        codec,
        canDecode: await audio.canDecode(),
        sampleRate: await audio.getSampleRate(),
        channels: await audio.getNumberOfChannels(),
        gain: 1,
        ...(await sampleDepth(audio, codec)),
      };
      if (codec?.startsWith('pcm-s32')) warnings.push('INT32_REDUCED');
    }
    return { input, info };
  } catch (error) {
    input.dispose();
    throw error;
  }
}

async function sampleDepth(track: InputAudioTrack, codec: string | null) {
  let bitDepth: BitDepth = 16;
  if (codec === 'flac') {
    // La descripción es 'fLaC', la cabecera del bloque y STREAMINFO.
    const description = (await track.getDecoderConfig())?.description;
    if (description) {
      const bytes = ArrayBuffer.isView(description)
        ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
        : new Uint8Array(description);
      const bits = (((bytes[20] ?? 0) & 1) << 4 | (bytes[21] ?? 0) >> 4) + 1;
      if (bits > 16) bitDepth = 24;
    }
  } else if (codec?.startsWith('pcm-f')) bitDepth = 'float';
  else if (codec && /^pcm-s(24|32)/.test(codec)) bitDepth = 24;
  return { bitDepth, lossless: codec === 'flac' || !!codec?.startsWith('pcm-') };
}
