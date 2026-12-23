import { execFileSync } from 'node:child_process';
import { expect, type Page } from '@playwright/test';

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
