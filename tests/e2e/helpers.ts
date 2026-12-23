import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, type TestInfo } from '@playwright/test';

export const media = (name: string) => `tests/fixtures/media/${name}`;

/** Sin selector de archivos la app ofrece un enlace de descarga, que sí se puede automatizar. */
export const useDownloads = (page: Page) =>
  page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showSaveFilePicker');
  });

export async function openFile(page: Page, name: string) {
  await page.goto('/');
  await page.getByLabel('Elige un video o un audio').setInputFiles(media(name));
  await expect(page.getByTestId('file-name')).toHaveText(name.split('/').at(-1)!, { timeout: 30_000 });
}

export const probe = (path: string) =>
  JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-of', 'json', '-show_streams', '-show_format', path], {
      encoding: 'utf8',
    }),
  ) as { streams: Record<string, string | number>[]; format: { duration: string; tags?: Record<string, string> } };

/** Huella de las muestras de un tramo, siempre como enteros de 32 bits. */
export const pcmHash = (path: string, frames?: [number, number]) =>
  execFileSync(
    'ffmpeg',
    ['-nostdin', '-v', 'error', '-i', path]
      .concat(frames ? ['-af', `atrim=start_sample=${frames[0]}:end_sample=${frames[1]}`] : [])
      .concat(['-c:a', 'pcm_s32le', '-f', 'md5', '-']),
    { encoding: 'utf8' },
  ).trim();

/** Sin selector de carpetas las pistas se descargan en un ZIP. */
export const withoutPickers = (page: Page) =>
  page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showSaveFilePicker');
    Reflect.deleteProperty(window, 'showDirectoryPicker');
  });

/** Exporta las pistas, descomprime el ZIP y devuelve sus rutas en orden. */
export async function exportAlbum(page: Page, info: TestInfo, count: number, folderName: string) {
  await page.getByRole('button', { name: `Exportar ${count} pistas` }).click();
  const link = page.getByRole('link', { name: `Descargar ${folderName}.zip` });
  await expect(link).toBeVisible({ timeout: 30_000 });
  const download = page.waitForEvent('download');
  await link.click();
  const zip = info.outputPath('album.zip');
  await (await download).saveAs(zip);
  const folder = info.outputPath('album');
  mkdirSync(folder);
  execFileSync('bsdtar', ['-xf', zip, '-C', folder]);
  const album = join(folder, folderName);
  return readdirSync(album)
    .sort()
    .map((name) => join(album, name));
}

/** Huella de todas las pistas seguidas. */
export function joinedHash(paths: string[], info: TestInfo) {
  const joined = info.outputPath('unido.wav');
  const inputs = paths.flatMap((path) => ['-i', path]);
  const filter = `${paths.map((_, i) => `[${i}:a]`).join('')}concat=n=${paths.length}:v=0:a=1`;
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...inputs, '-filter_complex', filter, '-c:a', 'pcm_s32le', joined]);
  return pcmHash(joined);
}

/** Temporales de todas las pestañas: cada una tiene su carpeta. */
export const temporaryNames = (page: Page) =>
  page.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('temp');
    const list: string[] = [];
    for await (const folder of root.values()) {
      if (folder.kind === 'directory') for await (const name of (folder as FileSystemDirectoryHandle).keys()) list.push(name);
    }
    return list.sort();
  });

/** Amplitud de un tono entre dos instantes de una pista de audio. */
export function level(path: string, frequency: number, from: number, to: number, stream = 0) {
  const raw = execFileSync(
    'ffmpeg',
    ['-nostdin', '-v', 'error', '-i', path, '-map', `0:a:${stream}`, '-af', 'pan=mono|c0=c0', '-ar', '48000', '-f', 'f32le', '-'],
    { maxBuffer: 1 << 28 },
  );
  const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)).subarray(from * 48_000, to * 48_000);
  let [re, im] = [0, 0];
  samples.forEach((value, i) => {
    re += value * Math.cos((2 * Math.PI * frequency * i) / 48_000);
    im += value * Math.sin((2 * Math.PI * frequency * i) / 48_000);
  });
  return (2 * Math.hypot(re, im)) / samples.length;
}
