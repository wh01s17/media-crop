import { AudioSampleSink, type AudioSample } from 'mediabunny';
import type { SplitJob, SplitTrack } from '../domain/types';
import { createAudioWriter } from './audio-writer';
import { MediaError } from './errors';
import type { OpenedMedia } from './open';
import { openSink, removeTemp, sinkFor, type ByteSink } from './target';

type OnProgress = (ratio: number, track?: number) => void;
type Finished = { track: SplitTrack; blob?: Blob };

/** Lee el audio una sola vez y cambia de salida en cada límite, en muestras enteras. */
async function* splitTracks(
  { input, info }: OpenedMedia,
  job: SplitJob,
  openTrack: (track: SplitTrack) => Promise<ByteSink>,
  onProgress: OnProgress,
  signal: AbortSignal,
): AsyncGenerator<Finished> {
  const source = await input.getPrimaryAudioTrack();
  if (!source || !info.audio) throw new MediaError('NO_AUDIO_TRACK');
  if (!info.audio.canDecode) throw new MediaError('UNSUPPORTED_CODEC', info.audio.codec ?? '');

  const { sampleRate, channels, bitDepth, gain } = info.audio;
  const begin = job.tracks[0]!.startSample;
  const finish = job.tracks.at(-1)!.endSample;
  const samples = new AudioSampleSink(source).samples(begin / sampleRate, finish / sampleRate);
  let sample: AudioSample | undefined;

  try {
    for (const [index, track] of job.tracks.entries()) {
      const { startSample, endSample } = track;
      const sink = await openTrack(track);
      let blob: Blob | undefined;
      let cancelWriter = async () => {};
      try {
        const writer = await createAudioWriter(sink, {
          format: job.format,
          sampleRate,
          channels,
          bitDepth,
          gain,
          bitrate: job.bitrate,
          totalFrames: endSample - startSample,
          tags: track.tags,
        });
        cancelWriter = () => writer.cancel();
        while (true) {
          signal.throwIfAborted();
          sample ??= (await samples.next()).value ?? undefined;
          if (!sample) break;
          const first = Math.round(sample.timestamp * sampleRate);
          const last = first + sample.numberOfFrames;
          const from = Math.max(0, startSample - first);
          const to = Math.min(sample.numberOfFrames, endSample - first);
          if (from < to) {
            using part = sample.trim(from, to);
            await writer.add(part);
            onProgress((first + to - begin) / (finish - begin), index + 1);
          }
          // Si sobra audio, pertenece a la pista siguiente.
          if (last > endSample) break;
          sample.close();
          sample = undefined;
          if (last === endSample) break;
        }
        await writer.finish();
        blob = await sink.close();
      } catch (error) {
        await cancelWriter().catch(() => {});
        await sink.abort().catch(() => {});
        throw error;
      }
      yield { track, blob };
    }
  } finally {
    sample?.close();
    await samples.return();
  }
}

/** Las pistas terminadas se conservan aunque se cancele el resto. */
export async function splitToDirectory(
  media: OpenedMedia,
  job: SplitJob,
  directory: FileSystemDirectoryHandle,
  onProgress: OnProgress,
  signal: AbortSignal,
) {
  const open = async ({ fileName }: SplitTrack) =>
    sinkFor(await directory.getFileHandle(fileName, { create: true }));
  for await (const _ of splitTracks(media, job, open, onProgress, signal));
}

/** Crea cada pista como temporal, la añade al ZIP y la borra antes de seguir. */
export async function splitToZip(media: OpenedMedia, job: SplitJob, onProgress: OnProgress, signal: AbortSignal) {
  const { makeZip } = await import('client-zip');
  async function* files() {
    for await (const { track, blob } of splitTracks(media, job, () => openSink({ type: 'opfs' }), onProgress, signal)) {
      const file = blob as File;
      try {
        yield { name: `${job.folder}/${track.fileName}`, input: file };
      } finally {
        await removeTemp(file.name);
      }
    }
  }

  const sink = await openSink({ type: 'opfs' });
  try {
    let position = 0;
    for await (const chunk of makeZip(files())) {
      await sink.write(chunk as Uint8Array<ArrayBuffer>, position);
      position += chunk.byteLength;
    }
    return await sink.close();
  } catch (error) {
    await sink.abort().catch(() => {});
    throw error;
  }
}
