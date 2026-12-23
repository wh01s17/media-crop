import { partJob } from '../domain/parts';
import type { PartsJob } from '../domain/types';
import { exportVideo } from './export-video';
import type { MediaLibrary } from './library';
import type { OpenedMedia } from './open';
import type { OpenFile } from './save-many';

type Context = {
  library: MediaLibrary;
  onProgress: (ratio: number, part?: number) => void;
  signal: AbortSignal;
};

/** Exporta cada parte del video en su propio archivo. */
export async function* exportParts(
  media: OpenedMedia,
  { video, parts }: PartsJob,
  open: OpenFile,
  { library, onProgress, signal }: Context,
) {
  const total = video.trim.end - video.trim.start;
  for (const [index, { trim, fileName }] of parts.entries()) {
    signal.throwIfAborted();
    const done = trim.start - video.trim.start;
    const report = (ratio: number) => onProgress((done + ratio * (trim.end - trim.start)) / total, index + 1);
    report(0);
    const sink = await open(fileName);
    let blob: Blob | undefined;
    try {
      await exportVideo(media, partJob(video, trim), sink, library, report, signal);
      blob = await sink.close();
    } catch (error) {
      await sink.abort().catch(() => {});
      throw error;
    }
    yield { fileName, blob };
  }
}
