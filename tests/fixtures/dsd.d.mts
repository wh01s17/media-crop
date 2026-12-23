export const DSD64: number;
export function modulate(signal: (time: number) => number, bits: number): Uint8Array;
export function dsf(planes: Uint8Array[], bits: number): Buffer<ArrayBuffer>;
export function dff(planes: Uint8Array[], compression?: string): Buffer<ArrayBuffer>;
export function tone(frequency: number, amplitude: number): (time: number) => number;
