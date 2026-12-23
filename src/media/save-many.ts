import { openSink, removeTemp, sinkFor, type ByteSink } from './target';

export type OpenFile = (fileName: string) => Promise<ByteSink>;
/** Crea los archivos de uno en uno. */
export type Produce = (open: OpenFile) => AsyncGenerator<{ fileName: string; blob?: Blob }>;

/** Los archivos terminados se conservan aunque se cancele el resto. */
export async function saveToDirectory(produce: Produce, directory: FileSystemDirectoryHandle) {
  const open: OpenFile = async (fileName) => sinkFor(await directory.getFileHandle(fileName, { create: true }));
  for await (const _ of produce(open));
}

/** Crea cada archivo como temporal, lo añade al ZIP y lo borra antes de seguir. */
export async function saveToZip(produce: Produce, folder: string) {
  const { makeZip } = await import('client-zip');
  async function* files() {
    for await (const { fileName, blob } of produce(() => openSink({ type: 'opfs' }))) {
      const file = blob as File;
      try {
        yield { name: `${folder}/${fileName}`, input: file };
      } finally {
        await removeTemp(file.name);
      }
    }
  }

  const sink = await openSink({ type: 'opfs' });
  try {
    let position = 0;
    for await (const chunk of makeZip(files())) {
      await sink.write(chunk as Uint8Array<ArrayBuffer>, position);
      position += chunk.byteLength;
    }
    return await sink.close();
  } catch (error) {
    await sink.abort().catch(() => {});
    throw error;
  }
}
