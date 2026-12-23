import { canEncodeAudio, canEncodeVideo } from 'mediabunny';
import type { Size } from '../domain/types';
import { MediaError } from './errors';

const loaders = {
  aac: async () => (await import('@mediabunny/aac-encoder')).registerAacEncoder(),
  mp3: async () => (await import('@mediabunny/mp3-encoder')).registerMp3Encoder(),
  flac: async () => (await import('@mediabunny/flac-encoder')).registerFlacEncoder(),
};

/** Carga la extensión solo si el navegador no sabe codificar el formato. */
export async function ensureAudioEncoder(codec: keyof typeof loaders) {
  if (!(await canEncodeAudio(codec))) await loaders[codec]();
}

export async function ensureH264(size: Size) {
  if (!(await canEncodeVideo('avc', size))) throw new MediaError('NO_H264_ENCODER');
}
