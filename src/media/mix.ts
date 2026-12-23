import { AudioSample, AudioSampleSink, AudioSampleSource, Quality, type Output } from 'mediabunny';
import { softClip } from '../domain/mix';
import type { AudioMix, MixLane, Trim } from '../domain/types';
import { MediaError, toMediaError } from './errors';
import type { MediaLibrary } from './library';
import type { OpenedMedia } from './open';
import { MIX_RATE, StereoReader } from './resample';

const BLOCK_FRAMES = 4800;
/** Entrada y salida suaves de los audios añadidos, para que el corte no chasquee. */
const FADE_SECONDS = 0.005;

type Reader = { lane: MixLane; reader: StereoReader };
type Options = {
  mix: AudioMix;
  trim: Trim;
  bitrate: number;
  current: OpenedMedia;
  library: MediaLibrary;
  signal: AbortSignal;
};

async function openLane(lane: MixLane, { current, library, signal, trim }: Options): Promise<Reader> {
  const label = lane.file?.name ?? lane.name;
  const media = lane.file
    ? await library.get(lane.key!, lane.file, { onProgress: () => {}, signal }).catch((error) => {
        const { code, message } = toMediaError(error);
        throw new MediaError(code, `${label}: ${message}`);
      })
    : current;
  const tracks = await media.input.getAudioTracks();
  const track = lane.file ? await media.input.getPrimaryAudioTrack() : tracks.find(({ number }) => number === lane.track);
  if (!track) throw new MediaError('NO_AUDIO_TRACK', label);
  if (!(await track.canDecode())) throw new MediaError('UNSUPPORTED_CODEC', label);

  // Las pistas del video siguen su corte; las añadidas tienen su propio inicio.
  const start = lane.file ? lane.from : trim.start;
  const rest = start + (trim.end - trim.start) - (lane.file ? lane.at : 0);
  const end = lane.file ? Math.min(lane.to, rest) : rest;
  const margin = 0.1;
  const samples = new AudioSampleSink(track).samples(Math.max(0, start - margin), Math.max(start, end) + margin);
  return { lane, reader: new StereoReader(samples, await track.getSampleRate()) };
}

/** Audio de una pista para un tramo del corte, con su volumen aplicado. */
async function renderLane({ lane, reader }: Reader, trim: Trim, time: number, count: number) {
  const silent = lane.file ? Math.min(count, Math.max(0, Math.ceil((lane.at - time) * MIX_RATE))) : 0;
  const planes = [new Float32Array(count), new Float32Array(count)];
  if (silent === count) return planes;
  const clipTime = time + silent / MIX_RATE;
  const source = await reader.read(lane.file ? clipTime - lane.at + lane.from : trim.start + clipTime, count - silent);
  source.forEach((plane, channel) => {
    for (let i = 0; i < plane.length; i++) {
      const position = clipTime + i / MIX_RATE - lane.at;
      const edge = lane.file ? Math.min(position, lane.to - lane.from - position) / FADE_SECONDS : 1;
      planes[channel]![silent + i] = plane[i]! * lane.volume * Math.max(0, Math.min(1, edge));
    }
  });
  return planes;
}

/**
 * Añade a la salida el audio del video: una sola pista con todo mezclado o una por audio.
 * Hay que llamarla antes de iniciar la salida; devuelve la función que genera el audio.
 */
export async function addMixedAudio(output: Output, options: Options): Promise<() => Promise<void>> {
  const { mix, trim, bitrate, signal } = options;
  const readers: Reader[] = [];
  const close = () => Promise.all(readers.map(({ reader }) => reader.close()));
  try {
    for (const lane of mix.lanes) readers.push(await openLane(lane, options));
  } catch (error) {
    await close();
    throw error;
  }

  const groups = mix.separate ? readers.map((reader) => [reader]) : [readers];
  const outputs = groups.map((group, index) => {
    const source = new AudioSampleSource({ codec: 'aac', quality: new Quality({ bitrate }) });
    const { name, language } = group[0]!.lane;
    output.addAudioTrack(source, mix.separate ? { name, languageCode: language, disposition: { default: index === 0 } } : {});
    return { group, source };
  });

  return async () => {
    const total = Math.round((trim.end - trim.start) * MIX_RATE);
    try {
      for (let frame = 0; frame < total; frame += BLOCK_FRAMES) {
        const count = Math.min(BLOCK_FRAMES, total - frame);
        for (const { group, source } of outputs) {
          signal.throwIfAborted();
          const data = new Float32Array(count * 2);
          for (const reader of group) {
            const planes = await renderLane(reader, trim, frame / MIX_RATE, count);
            planes.forEach((plane, channel) => {
              for (let i = 0; i < count; i++) data[channel * count + i]! += plane[i]!;
            });
          }
          if (group.length > 1) for (let i = 0; i < data.length; i++) data[i] = softClip(data[i]!);
          using sample = new AudioSample({
            data,
            format: 'f32-planar',
            numberOfChannels: 2,
            sampleRate: MIX_RATE,
            timestamp: frame / MIX_RATE,
          });
          await source.add(sample);
        }
      }
      for (const { source } of outputs) source.close();
    } finally {
      await close();
    }
  };
}
