import { MediaError } from './errors';
import { openMedia, type OpenedMedia, type OpenOptions } from './open';
import { removeTemp } from './target';

type Entry = {
  key: number;
  sampleRate?: number;
  /** Disponible al terminar de abrirse. */
  media?: OpenedMedia;
  opening: Promise<OpenedMedia>;
  controller: AbortController;
  listeners: Set<(ratio: number) => void>;
};

async function dispose({ input, preview }: OpenedMedia) {
  input.dispose();
  if (preview) await removeTemp(preview.name);
}

/**
 * Audios abiertos de un mismo álbum. Convertir WV o DSD es lento, así que cada uno se convierte
 * una vez y se comparte entre la vista previa, la preparación en segundo plano y la exportación.
 */
export class MediaLibrary {
  private entries: Entry[] = [];

  /** `key` identifica el archivo: dos con el mismo nombre y tamaño pueden ser distintos. */
  async get(key: number, file: File, { sampleRate, onProgress, signal }: OpenOptions): Promise<OpenedMedia> {
    signal.throwIfAborted();
    const entry = this.find(key, sampleRate) ?? this.add(key, file, sampleRate);
    if (entry.media) return entry.media;

    entry.listeners.add(onProgress);
    let cancel = () => {};
    const cancelled = new Promise<never>((_, reject) => {
      cancel = () => reject(new MediaError('CANCELLED'));
      signal.addEventListener('abort', cancel, { once: true });
    });
    try {
      return await Promise.race([entry.opening, cancelled]);
    } finally {
      signal.removeEventListener('abort', cancel);
      entry.listeners.delete(onProgress);
      // Solo se interrumpe si nadie más lo espera.
      if (!entry.media && entry.listeners.size === 0) entry.controller.abort();
    }
  }

  /** Cierra todos los audios, salvo el indicado, y borra sus temporales. */
  async clear(keep?: OpenedMedia) {
    const removed = this.entries.filter(({ media }) => !media || media !== keep);
    this.entries = this.entries.filter((entry) => !removed.includes(entry));
    await Promise.all(removed.map((entry) => this.close(entry)));
  }

  private find(key: number, sampleRate?: number) {
    return this.entries.find((entry) => {
      if (entry.key !== key || entry.controller.signal.aborted) return false;
      // La frecuencia solo cambia el resultado en DSD.
      if (entry.media && !entry.media.info.dsd) return true;
      return sampleRate === undefined || entry.sampleRate === sampleRate;
    });
  }

  private add(key: number, file: File, sampleRate?: number) {
    const controller = new AbortController();
    const listeners: Entry['listeners'] = new Set();
    const onProgress = (ratio: number) => listeners.forEach((listener) => listener(ratio));
    const opening = openMedia(file, { sampleRate, onProgress, signal: controller.signal });
    const entry: Entry = { key, sampleRate, opening, controller, listeners };
    this.entries.push(entry);
    opening.then(
      (media) => {
        entry.media = media;
        entry.sampleRate = media.info.audio?.sampleRate;
        // La versión a otra frecuencia ya no hace falta.
        const old = this.entries.filter((other) => other !== entry && other.key === key);
        this.entries = this.entries.filter((other) => !old.includes(other));
        old.forEach((other) => void this.close(other));
      },
      () => {
        this.entries = this.entries.filter((other) => other !== entry);
      },
    );
    return entry;
  }

  private async close({ controller, opening }: Entry) {
    controller.abort();
    const media = await opening.catch(() => undefined);
    if (media) await dispose(media);
  }
}
