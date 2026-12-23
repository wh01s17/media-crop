import type { AudioSample } from 'mediabunny';

export const MIX_RATE = 48_000;

const ZERO_CROSSINGS = 32;
const PHASES = 512;
const BETA = 9;
/** Deja sitio a la transición del filtro antes de la frecuencia límite. */
const BANDWIDTH = 0.94;

function besselI0(x: number) {
  let sum = 1;
  let term = 1;
  for (let k = 1; term > sum * 1e-12; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
  }
  return sum;
}

/** Medio filtro sinc con ventana de Kaiser, tabulado para interpolar entre fases. */
function buildKernel(inputRate: number) {
  const cutoff = Math.min(1, MIX_RATE / inputRate) * BANDWIDTH;
  const half = Math.ceil(ZERO_CROSSINGS / cutoff);
  const table = new Float32Array(half * PHASES + 2);
  for (let i = 0; i < half * PHASES; i++) {
    const x = i / PHASES;
    const sinc = i === 0 ? 1 : Math.sin(Math.PI * cutoff * x) / (Math.PI * cutoff * x);
    table[i] = (cutoff * sinc * besselI0(BETA * Math.sqrt(1 - (x / half) ** 2))) / besselI0(BETA);
  }
  return { half, table };
}

type Stereo = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

function toStereo(sample: AudioSample): Stereo {
  const plane = (planeIndex: number) => {
    const data = new Float32Array(sample.numberOfFrames);
    sample.copyTo(data, { planeIndex, format: 'f32-planar' });
    return data;
  };
  const left = plane(0);
  if (sample.numberOfChannels === 1) return [left, left];
  const right = plane(1);
  // Orden habitual: L, R, C, LFE, Ls, Rs. El canal de graves se omite, como en cualquier mezcla a estéreo.
  if (sample.numberOfChannels >= 5) {
    const [center, surroundLeft, surroundRight] = [2, sample.numberOfChannels - 2, sample.numberOfChannels - 1].map(plane);
    for (let i = 0; i < left.length; i++) {
      left[i]! += Math.SQRT1_2 * (center![i]! + surroundLeft![i]!);
      right[i]! += Math.SQRT1_2 * (center![i]! + surroundRight![i]!);
    }
  }
  return [left, right];
}

/** Lee una pista por partes y la entrega en estéreo a 48 kHz desde cualquier instante, siempre hacia delante. */
export class StereoReader {
  private data: Stereo = [new Float32Array(0), new Float32Array(0)];
  /** Muestra de la pista a la que corresponde el principio de `data`. */
  private start = 0;
  private ended = false;
  private readonly kernel;

  constructor(
    private readonly samples: AsyncIterator<AudioSample>,
    private readonly sampleRate: number,
  ) {
    this.kernel = buildKernel(sampleRate);
  }

  /** Donde no hay audio devuelve silencio. */
  async read(time: number, count: number): Promise<Stereo> {
    const { half, table } = this.kernel;
    const step = this.sampleRate / MIX_RATE;
    const first = time * this.sampleRate;
    await this.load(Math.floor(first) - half, Math.ceil(first + count * step) + half + 1);

    const output: Stereo = [new Float32Array(count), new Float32Array(count)];
    const isDirect = step === 1 && Math.abs(first - Math.round(first)) < 1e-6;
    for (const [channel, data] of this.data.entries()) {
      const target = output[channel]!;
      for (let i = 0; i < count; i++) {
        const position = first + i * step - this.start;
        if (isDirect) {
          target[i] = data[Math.round(position)] ?? 0;
          continue;
        }
        const from = Math.max(0, Math.ceil(position - half));
        const to = Math.min(data.length - 1, Math.floor(position + half));
        let sum = 0;
        for (let j = from; j <= to; j++) {
          const phase = Math.abs(position - j) * PHASES;
          const index = phase | 0;
          sum += data[j]! * (table[index]! + (phase - index) * (table[index + 1]! - table[index]!));
        }
        target[i] = sum;
      }
    }
    return output;
  }

  close = async () => void (await this.samples.return?.());

  /** Deja en memoria solo las muestras de `from` a `to`. */
  private async load(from: number, to: number) {
    const parts: { offset: number; stereo: Stereo }[] = [];
    let end = this.start + this.data[0].length;
    while (!this.ended && end < to) {
      const { value, done } = await this.samples.next();
      if (done || !value) {
        this.ended = true;
        break;
      }
      using sample = value;
      const offset = Math.round(sample.timestamp * this.sampleRate);
      end = Math.max(end, offset + sample.numberOfFrames);
      if (offset + sample.numberOfFrames > from) parts.push({ offset, stereo: toStereo(sample) });
    }
    const length = Math.max(0, end - from);
    this.data = this.data.map((old, channel) => {
      const next = new Float32Array(length);
      const place = (source: Float32Array, offset: number) => {
        const skip = Math.max(0, from - offset);
        if (skip < source.length) next.set(source.subarray(skip), offset + skip - from);
      };
      place(old, this.start);
      for (const { offset, stereo } of parts) place(stereo[channel]!, offset);
      return next;
    }) as Stereo;
    this.start = from;
  }
}
