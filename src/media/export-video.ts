import { Conversion, Mp4OutputFormat, Output, Quality, type ConversionVideoOptions } from 'mediabunny';
import { cropToPixels } from '../domain/crop';
import type { AudioMix, Size, VideoJob } from '../domain/types';
import { BlurredFit } from './blurred-fit';
import { ensureAudioEncoder, ensureH264 } from './encoders';
import { MediaError } from './errors';
import type { MediaLibrary } from './library';
import { addMixedAudio } from './mix';
import type { OpenedMedia } from './open';
import { sinkTarget, type ByteSink } from './target';

export async function exportVideo(
  media: OpenedMedia,
  job: VideoJob,
  sink: ByteSink,
  library: MediaLibrary,
  onProgress: (ratio: number) => void,
  signal: AbortSignal,
) {
  const { input, info } = media;
  const { mix } = job;
  if (!info.video) throw new MediaError('NO_VIDEO_TRACK');
  if (!info.video.canDecode) throw new MediaError('UNSUPPORTED_CODEC', info.video.codec ?? '');
  await ensureH264(job.size);
  if (mix ? mix.lanes.length > 0 : info.audio) await ensureAudioEncoder('aac');

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: sinkTarget(sink) });
  const conversion = await Conversion.init({
    input,
    output,
    // Con mezcla propia la conversión solo se ocupa de la imagen.
    composable: !!mix,
    tracks: 'primary',
    trim: job.trim,
    video: {
      ...(job.crop
        ? { crop: cropToPixels(job.crop, info.video), ...job.size, fit: 'cover' }
        : fitOptions(job.size)),
      codec: 'avc',
      quality: new Quality({ bitrate: job.videoBitrate }),
      allowTransformationMetadata: false,
    },
    audio: mix ? { discard: true } : { codec: 'aac', quality: new Quality({ bitrate: job.audioBitrate }) },
    ...(!mix && { tags: {} }),
    showWarnings: false,
  });
  const discarded = conversion.discardedTracks.find(({ reason }) => reason !== 'discarded_by_user');
  if (!conversion.isValid || discarded) throw new MediaError('TRACK_DISCARDED', discarded?.reason);

  conversion.onProgress = onProgress;
  const cancel = () => void conversion.cancel();
  signal.addEventListener('abort', cancel);
  try {
    signal.throwIfAborted();
    if (mix) await executeWithMix(conversion, output, mix, media, job, library, signal);
    else await conversion.execute();
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

/** Video completo sobre fondo difuminado. */
function fitOptions({ width, height }: Size): ConversionVideoOptions {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { alpha: false })!;
  const fit = new BlurredFit(canvas);
  return {
    processedWidth: width,
    processedHeight: height,
    process(sample) {
      const image = { width: sample.displayWidth, height: sample.displayHeight };
      fit.draw(context, image, (target, ...box) => sample.draw(target, ...box));
      return canvas;
    },
  };
}

async function executeWithMix(
  conversion: Conversion,
  output: Output,
  mix: AudioMix,
  current: OpenedMedia,
  { trim, audioBitrate }: VideoJob,
  library: MediaLibrary,
  signal: AbortSignal,
) {
  const failed = new AbortController();
  const stop = AbortSignal.any([signal, failed.signal]);
  try {
    const writeAudio =
      mix.lanes.length > 0
        ? await addMixedAudio(output, { mix, trim, bitrate: audioBitrate, current, library, signal: stop })
        : async () => {};
    await output.start();
    const tasks = [conversion.execute(), writeAudio()];
    try {
      await Promise.all(tasks);
    } catch (error) {
      // Si falla la imagen o el sonido, se detiene lo otro antes de cerrar la salida.
      failed.abort();
      await conversion.cancel();
      await Promise.allSettled(tasks);
      throw error;
    }
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  }
}
