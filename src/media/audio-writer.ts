import {
  AudioSample,
  AudioSampleSource,
  FlacOutputFormat,
  Mp3OutputFormat,
  Mp4OutputFormat,
  Output,
  Quality,
  WavOutputFormat,
  type AudioCodec,
  type MetadataTags,
  type OutputFormat,
} from 'mediabunny';
import type { AudioFormat, BitDepth, TrackTags } from '../domain/types';
import { ensureAudioEncoder } from './encoders';
import { sinkTarget, type ByteSink } from './target';
import { createWavpackEncoder } from './wavpack';

export type WriterOptions = {
  format: AudioFormat;
  sampleRate: number;
  channels: number;
  bitDepth: BitDepth;
  bitrate?: number;
  /** Muestras previstas; decide si el WAV necesita RF64 y fija la duración del WV. */
  totalFrames: number;
  tags?: TrackTags;
  /** Factor de volumen; 1 deja las muestras intactas. */
  gain?: number;
};

export interface AudioWriter {
  /** No cierra la muestra recibida. */
  add(sample: AudioSample): Promise<void>;
  finish(): Promise<void>;
  cancel(): Promise<void>;
}

const WAV_LIMIT_BYTES = 4_000_000_000;
const PCM_CODECS = { 16: 'pcm-s16', 24: 'pcm-s24', float: 'pcm-f32' } as const;

/** Entero de 16 o 32 bits, o flotante. FLAC deduce de aquí si escribe 16 o 24 bits. */
const sampleFormat = (depth: BitDepth) => (depth === 16 ? 's16' : depth === 24 ? 's32' : 'f32');

export async function createAudioWriter(sink: ByteSink, options: WriterOptions): Promise<AudioWriter> {
  const create = options.format === 'wv' ? createWavpackWriter : createContainerWriter;
  const writer = await create(sink, options);
  const { gain = 1 } = options;
  if (gain === 1) return writer;
  return {
    ...writer,
    async add(sample) {
      using scaled = scale(sample, gain);
      await writer.add(scaled);
    },
  };
}

function scale(sample: AudioSample, gain: number) {
  const { numberOfFrames, numberOfChannels, sampleRate, timestamp } = sample;
  const data = new Float32Array(numberOfFrames * numberOfChannels);
  sample.copyTo(data, { planeIndex: 0, format: 'f32' });
  for (let i = 0; i < data.length; i++) data[i]! *= gain;
  return new AudioSample({ data, format: 'f32', numberOfChannels, sampleRate, timestamp });
}

function containerTags({ disc, date, ...tags }: TrackTags): MetadataTags {
  const parsed = date ? new Date(date) : undefined;
  return { ...tags, discNumber: disc, date: parsed && !Number.isNaN(parsed.getTime()) ? parsed : undefined };
}

async function createContainerWriter(sink: ByteSink, options: WriterOptions): Promise<AudioWriter> {
  const { format, sampleRate, channels, bitDepth, bitrate = 192_000 } = options;
  const lossy = format === 'mp3' || format === 'm4a';
  let codec: AudioCodec;
  let container: OutputFormat;

  switch (format) {
    case 'flac':
      await ensureAudioEncoder((codec = 'flac'));
      container = new FlacOutputFormat();
      break;
    case 'mp3':
      await ensureAudioEncoder((codec = 'mp3'));
      container = new Mp3OutputFormat();
      break;
    case 'm4a':
      await ensureAudioEncoder((codec = 'aac'));
      container = new Mp4OutputFormat({ fastStart: false });
      break;
    default: {
      codec = PCM_CODECS[bitDepth];
      const bytes = options.totalFrames * channels * (bitDepth === 'float' ? 4 : bitDepth / 8);
      container = new WavOutputFormat({ large: bytes > WAV_LIMIT_BYTES });
    }
  }

  const output = new Output({ format: container, target: sinkTarget(sink) });
  const source = new AudioSampleSource({
    codec,
    ...(lossy && {
      quality: new Quality({ bitrate }),
      transform: {
        ...(sampleRate > 48_000 && { sampleRate: sampleRate % 11_025 === 0 ? 44_100 : 48_000 }),
        ...(channels > 2 && { numberOfChannels: 2 }),
      },
    }),
  });
  output.addAudioTrack(source);
  if (options.tags) output.setMetadataTags(containerTags(options.tags));
  await output.start();

  const sampleType = lossy ? 'f32' : sampleFormat(bitDepth);
  let frames = 0;
  return {
    async add(sample) {
      const layout = { planeIndex: 0, format: sampleType } as const;
      const data = new ArrayBuffer(sample.allocationSize(layout));
      sample.copyTo(data, layout);
      using converted = new AudioSample({
        data,
        format: sampleType,
        numberOfChannels: channels,
        sampleRate,
        timestamp: frames / sampleRate,
      });
      frames += sample.numberOfFrames;
      await source.add(converted);
    },
    finish: () => output.finalize(),
    cancel: () => output.cancel(),
  };
}

async function createWavpackWriter(sink: ByteSink, options: WriterOptions): Promise<AudioWriter> {
  const { sampleRate, channels, bitDepth, totalFrames, tags } = options;
  const encoder = await createWavpackEncoder({ sampleRate, channels, bitDepth, tags });
  let position = 0;

  const append = async (bytes: Uint8Array) => {
    if (bytes.byteLength === 0) return;
    const copy = new Uint8Array(bytes);
    // Al escribir por partes el codificador no conoce el total; se anota en el primer bloque.
    if (position === 0) new DataView(copy.buffer).setUint32(12, totalFrames, true);
    await sink.write(copy, position);
    position += copy.byteLength;
  };

  return {
    async add(sample) {
      const planes = Array.from({ length: channels }, (_, planeIndex) => {
        const plane = new Float32Array(sample.numberOfFrames);
        sample.copyTo(plane, { planeIndex, format: 'f32-planar' });
        return plane;
      });
      await append(encoder.encode(planes));
    },
    finish: async () => append(encoder.flush()),
    cancel: async () => encoder.free(),
  };
}
