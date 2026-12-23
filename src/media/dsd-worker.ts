import { convertSegment, type DsdSegment } from './dsd';

self.onmessage = async ({ data }: MessageEvent<DsdSegment>) => {
  try {
    const planes = await convertSegment(data);
    self.postMessage({ planes }, { transfer: planes.map((plane) => plane.buffer) });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
