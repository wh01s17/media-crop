import { StreamTarget, type StreamTargetChunk } from 'mediabunny';
import { MediaError } from './errors';
import type { Destination } from './protocol';

/** Escritura con acceso aleatorio: WAV y FLAC corrigen su cabecera al terminar. */
export interface ByteSink {
  write(data: Uint8Array<ArrayBuffer>, position: number): Promise<void>;
  /** Devuelve el resultado, salvo si ya está en el archivo del usuario. */
  close(): Promise<Blob | undefined>;
  /** Descarta lo escrito. */
  abort(): Promise<void>;
}

class MemorySink implements ByteSink {
  private buffer = new Uint8Array(1 << 20);
  private size = 0;

  async write(data: Uint8Array<ArrayBuffer>, position: number) {
    const end = position + data.byteLength;
    if (end > this.buffer.byteLength) {
      const grown = new Uint8Array(Math.max(end, this.buffer.byteLength * 2));
      grown.set(this.buffer.subarray(0, this.size));
      this.buffer = grown;
    }
    this.buffer.set(data, position);
    this.size = Math.max(this.size, end);
  }

  async close() {
    return new Blob([this.buffer.subarray(0, this.size)]);
  }

  async abort() {
    this.buffer = new Uint8Array(0);
  }
}

class FileSink implements ByteSink {
  constructor(
    private readonly handle: FileSystemFileHandle,
    private readonly stream: FileSystemWritableFileStream,
  ) {}

  write(data: Uint8Array<ArrayBuffer>, position: number) {
    return this.stream.write({ type: 'write', data, position });
  }

  async close() {
    await this.stream.close();
    return undefined;
  }

  async abort() {
    await this.stream.abort();
    // El selector del navegador crea un archivo vacío; no se deja atrás.
    const handle = this.handle as FileSystemFileHandle & { remove?: () => Promise<void> };
    if ((await handle.getFile()).size === 0) await handle.remove?.();
  }
}

const TEMP_DIR = 'temp';

/**
 * Cada pestaña guarda sus temporales en su propia carpeta, y retiene un bloqueo con su nombre
 * mientras sigue abierta. Así se distinguen de los que dejó una pestaña ya cerrada.
 */
const session = crypto.randomUUID();
const lockName = (name: string) => `${TEMP_DIR}/${name}`;
const sessionLock = new Promise<void>((resolve) => {
  void navigator.locks.request(lockName(session), () => {
    resolve();
    return new Promise(() => {});
  });
});

const rootDirectory = async () =>
  (await navigator.storage.getDirectory()).getDirectoryHandle(TEMP_DIR, { create: true });

async function tempDirectory() {
  await sessionLock;
  return (await rootDirectory()).getDirectoryHandle(session, { create: true });
}

/** Comprueba que cabe un temporal de ese tamaño antes de empezar a escribirlo. */
export async function ensureSpace(bytes: number) {
  const { quota = Infinity, usage = 0 } = await navigator.storage.estimate();
  if (bytes > quota - usage) throw new MediaError('DISK_FULL');
}

class OpfsSink implements ByteSink {
  private constructor(
    private readonly name: string,
    private readonly handle: FileSystemFileHandle,
    private readonly access: FileSystemSyncAccessHandle,
  ) {}

  static async create() {
    const name = crypto.randomUUID();
    const handle = await (await tempDirectory()).getFileHandle(name, { create: true });
    return new OpfsSink(name, handle, await handle.createSyncAccessHandle());
  }

  async write(data: Uint8Array<ArrayBuffer>, position: number) {
    const written = this.access.write(data, { at: position });
    if (written < data.byteLength) throw new DOMException('Sin espacio', 'QuotaExceededError');
  }

  async close() {
    this.access.flush();
    this.access.close();
    return this.handle.getFile();
  }

  async abort() {
    this.access.close();
    await removeTemp(this.name);
  }
}

export async function openSink(destination: Destination): Promise<ByteSink> {
  switch (destination.type) {
    case 'memory':
      return new MemorySink();
    case 'opfs':
      return OpfsSink.create();
    case 'file':
      return new FileSink(destination.handle, await destination.handle.createWritable());
  }
}

export const sinkFor = (handle: FileSystemFileHandle): Promise<ByteSink> => openSink({ type: 'file', handle });

export async function removeTemp(name: string) {
  await (await tempDirectory()).removeEntry(name).catch(() => {});
}

/** Borra los temporales de pestañas ya cerradas y, con `own`, también los de esta. */
export async function clearTemp({ own }: { own: boolean }) {
  await sessionLock;
  const root = await rootDirectory();
  const { held = [] } = await navigator.locks.query();
  const inUse = new Set(held.map(({ name }) => name));
  const names: string[] = [];
  for await (const name of root.keys()) if ((own && name === session) || !inUse.has(lockName(name))) names.push(name);
  await Promise.all(names.map((name) => root.removeEntry(name, { recursive: true }).catch(() => {})));
}

/** Adapta un `ByteSink` a Mediabunny. Quien crea el sink se encarga de cerrarlo o descartarlo. */
export const sinkTarget = (sink: ByteSink) =>
  new StreamTarget(
    new WritableStream<StreamTargetChunk>({ write: ({ data, position }) => sink.write(data, position) }),
    { chunked: true, chunkSize: 4 << 20 },
  );
