import { ALL_FORMATS, AudioSample, BlobSource, Input, type InputAudioTrack } from 'mediabunny';
import type { BitDepth, MediaInfo, MediaWarning } from '../domain/types';
import { createAudioWriter, type AudioWriter } from './audio-writer';
import { MediaError } from './errors';
import { openSink } from './target';
import { decodeWavpack, readWavpackHeader, type WavpackHeader } from './wavpack';

export type OpenedMedia = { input: Input; info: MediaInfo; preview?: File };

type Progress = (ratio: number) => void;

export async function openMedia(file: File, onProgress: Progress, signal: AbortSignal): Promise<OpenedMedia> {
  const wavpack = await readWavpackHeader(file);
  if (!wavpack) return probe(file, []);

  const preview = await wavpackToWav(file, wavpack, onProgress, signal);
  const media = await probe(preview, wavpack.warnings);
  return { ...media, info: { ...media.info, container: 'WavPack' }, preview };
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
    if (audio) {
      const codec = await audio.getCodec();
      info.audio = {
        codec,
        canDecode: await audio.canDecode(),
        sampleRate: await audio.getSampleRate(),
        channels: await audio.getNumberOfChannels(),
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

/** Mediabunny y `<audio>` no leen WavPack: se trabaja sobre un WAV temporal en OPFS. */
async function wavpackToWav(file: File, { bitDepth }: WavpackHeader, onProgress: Progress, signal: AbortSignal) {
  const sink = await openSink({ type: 'opfs' });
  let writer: AudioWriter | undefined;
  try {
    let frames = 0;
    for await (const { channelData, sampleRate, ratio } of decodeWavpack(file)) {
      signal.throwIfAborted();
      const channels = channelData.length;
      const length = channelData[0]!.length;
      // El primer bloque permite estimar el total y saber si hará falta RF64.
      writer ??= await createAudioWriter(sink, {
        format: 'wav',
        sampleRate,
        channels,
        bitDepth,
        totalFrames: Math.ceil((length / ratio) * 1.5),
      });
      const data = new Float32Array(length * channels);
      channelData.forEach((plane, channel) => data.set(plane, channel * length));
      using sample = new AudioSample({
        data,
        format: 'f32-planar',
        numberOfChannels: channels,
        sampleRate,
        timestamp: frames / sampleRate,
      });
      await writer.add(sample);
      frames += length;
      onProgress(ratio);
    }
    if (!writer) throw new MediaError('UNSUPPORTED_FILE');
    await writer.finish();
    return (await sink.close()) as File;
  } catch (error) {
    await writer?.cancel().catch(() => {});
    await sink.abort();
    throw error;
  }
}
