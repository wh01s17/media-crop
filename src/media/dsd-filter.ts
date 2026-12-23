/**
 * Conversión de DSD a PCM: filtro paso bajo y reducción de frecuencia en varias etapas.
 *
 * La primera reduce ×8 leyendo tablas por byte (técnica de dsd2pcm) y las siguientes reducen ×2
 * con filtros de media banda, donde la mitad de los coeficientes es cero. Cada salida se calcula
 * centrada en su instante, así que no hay retardo que compensar.
 */

const STOPBAND_DB = 110;
/** Banda útil, como fracción de la frecuencia de salida; el resto hasta 0,55 es transición. */
const PASSBAND = 0.45;
const BETA = 0.1102 * (STOPBAND_DB - 8.7);

/** Patrón de silencio en DSD. Un byte a cero sería el valor mínimo y sonaría como un clic. */
export const DSD_SILENCE = 0x69;

/** Función de Bessel I0, para la ventana de Kaiser. */
function besselI0(x: number) {
  let sum = 1;
  let term = 1;
  for (let k = 1; term > sum * 1e-16; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
  }
  return sum;
}

/** Coeficientes necesarios para una transición dada como fracción de la frecuencia de entrada. */
const filterLength = (transition: number) => (STOPBAND_DB - 8) / (2.285 * 2 * Math.PI * transition);

/** Coeficiente a `offset` muestras del centro; `cutoff` es fracción de la frecuencia de entrada. */
function coefficient(offset: number, cutoff: number, half: number) {
  if (Math.abs(offset) > half) return 0;
  const sinc = offset === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * offset) / (Math.PI * offset);
  return (sinc * besselI0(BETA * Math.sqrt(1 - (offset / half) ** 2))) / besselI0(BETA);
}

type Stage<Input> = (input: Input) => Float64Array;

/** Suma de los 8 bits de cada byte por sus coeficientes, ya calculada para los 256 valores. */
function buildTables(ratio: number, lsbFirst: boolean) {
  const outputEdge = (1 - PASSBAND) / ratio;
  const half = Math.ceil(filterLength(1 / 8 - 2 * outputEdge) / 16) * 8;
  const weights = Array.from({ length: half * 2 }, (_, i) => coefficient(i - half, 1 / 16, half));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const tables = new Float64Array((half / 4) * 256);
  for (let i = 0; i < tables.length; i++) {
    for (let bit = 0; bit < 8; bit++) {
      const isOne = (i >> (lsbFirst ? bit : 7 - bit)) & 1;
      tables[i]! += ((isOne ? 1 : -1) * weights[(i >> 8) * 8 + bit]!) / total;
    }
  }
  return tables;
}

function createBitStage(tables: Float64Array): Stage<Uint8Array> {
  const length = tables.length / 256;
  let history = new Uint8Array(length / 2).fill(DSD_SILENCE);
  return (input) => {
    const bytes = new Uint8Array(history.length + input.length);
    bytes.set(history);
    bytes.set(input, history.length);
    const output = new Float64Array(Math.max(0, bytes.length - length + 1));
    for (let i = 0; i < output.length; i++) {
      let sum = 0;
      for (let j = 0; j < length; j++) sum += tables[(j << 8) + bytes[i + j]!]!;
      output[i] = sum;
    }
    history = bytes.slice(output.length);
    return output;
  };
}

/** Coeficientes impares de un filtro de media banda; el central vale 0,5 y los pares, cero. */
function halfBand(outputEdge: number) {
  const count = Math.ceil((filterLength(0.5 - 2 * outputEdge) + 1) / 4);
  const half = 2 * count - 1;
  const weights = Float64Array.from({ length: count }, (_, i) => coefficient(2 * i + 1, 0.25, half + 1));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => weight / (4 * total));
}

function createHalvingStage(weights: Float64Array): Stage<Float64Array> {
  const half = 2 * weights.length - 1;
  let history = new Float64Array(half);
  return (input) => {
    const data = new Float64Array(history.length + input.length);
    data.set(history);
    data.set(input, history.length);
    const output = new Float64Array(Math.max(0, Math.ceil((data.length - 2 * half) / 2)));
    for (let i = 0, center = half; i < output.length; i++, center += 2) {
      let sum = 0.5 * data[center]!;
      for (let k = 0, offset = 1; k < weights.length; k++, offset += 2)
        sum += weights[k]! * (data[center - offset]! + data[center + offset]!);
      output[i] = sum;
    }
    history = data.slice(output.length * 2);
    return output;
  };
}

/**
 * Convertidor de un canal. `ratio` es 16, 32 o 64. La salida va algo por detrás de la entrada:
 * al terminar hay que añadir silencio hasta completar las muestras esperadas.
 */
export function createDsdConverter(ratio: number, lsbFirst: boolean): (bytes: Uint8Array) => Float64Array {
  const bits = createBitStage(buildTables(ratio, lsbFirst));
  const halvings: Stage<Float64Array>[] = [];
  for (let step = 16; step <= ratio; step *= 2) {
    // En la última etapa la transición va de 0,45 a 0,55 de la salida; en las demás sobra espacio.
    const last = step === ratio;
    const edge = (last ? PASSBAND : 1 - PASSBAND) / (ratio / (step / 2));
    halvings.push(createHalvingStage(halfBand(edge)));
  }
  return (bytes) => halvings.reduce((data, halve) => halve(data), bits(bytes));
}
