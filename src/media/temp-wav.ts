import { AudioSample } from 'mediabunny';
import type { BitDepth } from '../domain/types';
import { createAudioWriter, type AudioWriter } from './audio-writer';
import { MediaError } from './errors';
import { openSink } from './target';

export type PcmChunk = { channelData: Float32Array[]; sampleRate: number; ratio: number };

type Options = {
  bitDepth: BitDepth;
  /** Si no se conoce, se estima con el primer bloque. */
  totalFrames?: number;
  onProgress: (ratio: number) => void;
  signal: AbortSignal;
};

/**
 * Mediabunny y `<audio>` no leen WavPack ni DSD: se trabaja sobre un WAV temporal en OPFS.
 * Devuelve también el pico, que en DSD puede superar el máximo de PCM.
 */
export async function pcmToWav(chunks: AsyncIterable<PcmChunk>, options: Options) {
  const { bitDepth, totalFrames, onProgress, signal } = options;
  const sink = await openSink({ type: 'opfs' });
  let writer: AudioWriter | undefined;
  let frames = 0;
  let peak = 0;
  try {
    for await (const { channelData, sampleRate, ratio } of chunks) {
      signal.throwIfAborted();
      const channels = channelData.length;
      const length = channelData[0]!.length;
      writer ??= await createAudioWriter(sink, {
        format: 'wav',
        sampleRate,
        channels,
        bitDepth,
        totalFrames: totalFrames ?? Math.ceil((length / ratio) * 1.5),
      });
      const data = new Float32Array(length * channels);
      channelData.forEach((plane, channel) => data.set(plane, channel * length));
      for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]!));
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
    return { file: (await sink.close()) as File, peak };
  } catch (error) {
    await writer?.cancel().catch(() => {});
    await sink.abort();
    throw error;
  }
}
