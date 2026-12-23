import { Conversion, Mp4OutputFormat, Output, Quality } from 'mediabunny';
import { cropToPixels } from '../domain/crop';
import type { VideoJob } from '../domain/types';
import { ensureAudioEncoder, ensureH264 } from './encoders';
import { MediaError } from './errors';
import type { OpenedMedia } from './open';
import { sinkTarget, type ByteSink } from './target';

export async function exportVideo(
  { input, info }: OpenedMedia,
  job: VideoJob,
  sink: ByteSink,
  onProgress: (ratio: number) => void,
  signal: AbortSignal,
) {
  if (!info.video) throw new MediaError('NO_VIDEO_TRACK');
  if (!info.video.canDecode) throw new MediaError('UNSUPPORTED_CODEC', info.video.codec ?? '');
  await ensureH264(job.size);
  if (info.audio) await ensureAudioEncoder('aac');

  const conversion = await Conversion.init({
    input,
    output: new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: sinkTarget(sink) }),
    tracks: 'primary',
    trim: job.trim,
    video: {
      crop: cropToPixels(job.crop, info.video),
      ...job.size,
      fit: 'cover',
      codec: 'avc',
      quality: new Quality({ bitrate: job.videoBitrate }),
      allowTransformationMetadata: false,
    },
    audio: { codec: 'aac', quality: new Quality({ bitrate: job.audioBitrate }) },
    tags: {},
    showWarnings: false,
  });
  const [discarded] = conversion.discardedTracks;
  if (!conversion.isValid || discarded) throw new MediaError('TRACK_DISCARDED', discarded?.reason);

  conversion.onProgress = onProgress;
  const cancel = () => void conversion.cancel();
  signal.addEventListener('abort', cancel);
  try {
    signal.throwIfAborted();
    await conversion.execute();
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
