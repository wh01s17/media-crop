import { AudioSampleSink } from 'mediabunny';
import { trimToFrames } from '../domain/trim';
import type { AudioJob } from '../domain/types';
import { createAudioWriter } from './audio-writer';
import { MediaError } from './errors';
import type { OpenedMedia } from './open';
import type { ByteSink } from './target';

/** Corta en muestras enteras, nunca en segundos. */
export async function exportAudio(
  { input, info }: OpenedMedia,
  job: AudioJob,
  sink: ByteSink,
  onProgress: (ratio: number) => void,
  signal: AbortSignal,
) {
  const track = await input.getPrimaryAudioTrack();
  if (!track || !info.audio) throw new MediaError('NO_AUDIO_TRACK');
  if (!info.audio.canDecode) throw new MediaError('UNSUPPORTED_CODEC', info.audio.codec ?? '');

  const { sampleRate, channels, bitDepth, gain } = info.audio;
  const { start, end } = trimToFrames(job.trim, sampleRate);
  const writer = await createAudioWriter(sink, {
    format: job.format,
    sampleRate,
    channels,
    bitDepth,
    gain,
    bitrate: job.bitrate,
    totalFrames: end - start,
  });

  try {
    const samples = new AudioSampleSink(track).samples(start / sampleRate, end / sampleRate);
    for await (using sample of samples) {
      signal.throwIfAborted();
      const first = Math.round(sample.timestamp * sampleRate);
      const from = Math.max(0, start - first);
      const to = Math.min(sample.numberOfFrames, end - first);
      if (from >= to) continue;
      using part = sample.trim(from, to);
      await writer.add(part);
      onProgress((first + to - start) / (end - start));
    }
    await writer.finish();
  } catch (error) {
    await writer.cancel().catch(() => {});
    throw error;
  }
}
