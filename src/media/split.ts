import { AudioSampleSink, type AudioSample } from 'mediabunny';
import type { SplitJob, SplitTrack } from '../domain/types';
import { createAudioWriter } from './audio-writer';
import { MediaError, toMediaError } from './errors';
import { openMedia, type OpenedMedia } from './open';
import { openSink, removeTemp, sinkFor, type ByteSink } from './target';

type OnProgress = (ratio: number, track?: number) => void;
type OpenTrack = (track: SplitTrack) => Promise<ByteSink>;
type Finished = { track: SplitTrack; blob?: Blob };
type Source = { media: OpenedMedia; tracks: SplitTrack[] };

export type SplitContext = {
  /** Audio abierto en el editor; lo usan las partes que no traen archivo propio. */
  current: OpenedMedia;
  onProgress: OnProgress;
  signal: AbortSignal;
};

async function disposeSource({ input, preview }: OpenedMedia) {
  input.dispose();
  if (preview) await removeTemp(preview.name);
}

/**
 * Abre todos los audios antes de cortar. Con WV y DSD ocupa lo mismo que un solo archivo
 * con el álbum entero, y permite aplicar a todas las pistas el mismo ajuste de volumen.
 */
async function openSources(job: SplitJob, { current, onProgress, signal }: SplitContext) {
  const sources: Source[] = [];
  const opened: OpenedMedia[] = [];
  const close = async () => void (await Promise.all(opened.map(disposeSource)));
  try {
    for (const [index, { file, sampleRate, tracks }] of job.parts.entries()) {
      signal.throwIfAborted();
      let media = current;
      if (file) {
        const report = (ratio: number) => onProgress((index + ratio) / job.parts.length / 2);
        media = await openMedia(file, { onProgress: report, signal, sampleRate }).catch((error) => {
          const { code, message } = toMediaError(error);
          throw new MediaError(code, `${file.name}: ${message}`);
        });
        opened.push(media);
      }
      const { audio } = media.info;
      if (!audio) throw new MediaError('NO_AUDIO_TRACK', file?.name);
      if (!audio.canDecode) throw new MediaError('UNSUPPORTED_CODEC', file?.name);
      // Los límites de las pistas están en muestras: con otra frecuencia no valdrían.
      if (audio.sampleRate !== sampleRate) throw new MediaError('UNKNOWN', `Frecuencia inesperada: ${audio.sampleRate} Hz`);
      sources.push({ media, tracks });
    }
  } catch (error) {
    await close();
    throw error;
  }
  return { sources, converted: opened.some(({ preview }) => preview), close };
}

async function* splitTracks(job: SplitJob, openTrack: OpenTrack, context: SplitContext): AsyncGenerator<Finished> {
  const { sources, converted, close } = await openSources(job, context);
  const base = converted ? 0.5 : 0;
  const seconds = ({ media, tracks }: Source) =>
    (tracks.at(-1)!.endSample - tracks[0]!.startSample) / media.info.audio!.sampleRate;
  const total = sources.reduce((sum, source) => sum + seconds(source), 0);
  const gain = Math.min(...sources.map(({ media }) => media.info.audio!.gain));
  let elapsed = 0;
  let firstTrack = 0;

  try {
    for (const source of sources) {
      const share = seconds(source);
      const onProgress: OnProgress = (ratio, track = 1) =>
        context.onProgress(base + ((1 - base) * (elapsed + ratio * share)) / total, firstTrack + track);
      yield* splitSource(source, job, gain, openTrack, onProgress, context.signal);
      elapsed += share;
      firstTrack += source.tracks.length;
    }
  } finally {
    await close();
  }
}

/** Lee el audio una sola vez y cambia de salida en cada límite, en muestras enteras. */
async function* splitSource(
  { media: { input, info }, tracks }: Source,
  job: SplitJob,
  gain: number,
  openTrack: OpenTrack,
  onProgress: OnProgress,
  signal: AbortSignal,
): AsyncGenerator<Finished> {
  const audioTrack = await input.getPrimaryAudioTrack();
  if (!audioTrack || !info.audio) throw new MediaError('NO_AUDIO_TRACK');

  const { sampleRate, channels, bitDepth } = info.audio;
  const begin = tracks[0]!.startSample;
  const finish = tracks.at(-1)!.endSample;
  const samples = new AudioSampleSink(audioTrack).samples(begin / sampleRate, finish / sampleRate);
  let sample: AudioSample | undefined;

  try {
    for (const [index, track] of tracks.entries()) {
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
export async function splitToDirectory(job: SplitJob, directory: FileSystemDirectoryHandle, context: SplitContext) {
  const open = async ({ fileName }: SplitTrack) =>
    sinkFor(await directory.getFileHandle(fileName, { create: true }));
  for await (const _ of splitTracks(job, open, context));
}

/** Crea cada pista como temporal, la añade al ZIP y la borra antes de seguir. */
export async function splitToZip(job: SplitJob, context: SplitContext) {
  const { makeZip } = await import('client-zip');
  async function* files() {
    for await (const { track, blob } of splitTracks(job, () => openSink({ type: 'opfs' }), context)) {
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
