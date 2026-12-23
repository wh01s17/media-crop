import { AudioSampleSink } from 'mediabunny';
import { MediaError } from './errors';
import type { OpenedMedia } from './open';
import type { PeaksChunk } from './protocol';

const PEAKS_PER_SECOND = 100;
const MAX_PEAKS = 1_000_000;
const SEND_EVERY_MS = 150;

/** Reduce el audio a pares mínimo y máximo por tramo, y descarta las muestras. */
export async function computePeaks(
  { input, info }: OpenedMedia,
  trackNumber: number | undefined,
  onChunk: (chunk: PeaksChunk) => void,
  signal: AbortSignal,
) {
  const track = trackNumber
    ? (await input.getAudioTracks()).find(({ number }) => number === trackNumber)
    : await input.getPrimaryAudioTrack();
  if (!track) throw new MediaError('NO_AUDIO_TRACK');
  if (!(await track.canDecode())) throw new MediaError('UNSUPPORTED_CODEC', (await track.getCodec()) ?? '');

  const sampleRate = await track.getSampleRate();
  const channels = await track.getNumberOfChannels();
  const perSecond = Math.min(PEAKS_PER_SECOND, MAX_PEAKS / info.duration);
  const total = Math.ceil(info.duration * perSecond);
  const data = new Float32Array(total * 2);
  let plane = new Float32Array(0);
  let sent = 0;
  let ready = 0;
  let lastSent = performance.now();

  const flush = () => {
    if (ready > sent) onChunk({ total, offset: sent, data: data.slice(sent * 2, ready * 2) });
    sent = ready;
    lastSent = performance.now();
  };

  for await (using sample of new AudioSampleSink(track).samples()) {
    signal.throwIfAborted();
    const frames = sample.numberOfFrames;
    if (plane.length < frames) plane = new Float32Array(frames);
    const first = Math.round(sample.timestamp * sampleRate);
    for (let channel = 0; channel < channels; channel++) {
      sample.copyTo(plane.subarray(0, frames), { planeIndex: channel, format: 'f32-planar' });
      for (let i = 0; i < frames; i++) {
        const bucket = Math.floor(((first + i) / sampleRate) * perSecond);
        if (bucket < 0 || bucket >= total) continue;
        const value = plane[i]!;
        if (value < data[bucket * 2]!) data[bucket * 2] = value;
        if (value > data[bucket * 2 + 1]!) data[bucket * 2 + 1] = value;
      }
    }
    // El último tramo puede seguir creciendo con la siguiente muestra.
    ready = Math.max(ready, Math.min(total, Math.floor(((first + frames) / sampleRate) * perSecond)));
    if (performance.now() - lastSent > SEND_EVERY_MS) flush();
  }
  ready = total;
  flush();
}
