import { execFileSync } from 'node:child_process';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { media, openFile, probe, useDownloads } from './helpers';

async function exportVideo(page: Page, info: TestInfo) {
  await page.getByLabel('Inicio', { exact: true }).fill('1');
  await page.getByLabel('Fin', { exact: true }).fill('4');
  await page.getByRole('button', { name: 'Exportar' }).click();
  const link = page.getByRole('link', { name: /Descargar/ });
  await expect(link.or(page.getByRole('alert'))).toBeVisible({ timeout: 60_000 });
  expect(await page.getByRole('alert').allTextContents()).toEqual([]);
  const download = page.waitForEvent('download');
  await link.click();
  const path = info.outputPath('salida.mp4');
  await (await download).saveAs(path);
  return path;
}

/** Amplitud de un tono entre dos instantes de una pista de audio. */
function level(path: string, frequency: number, from: number, to: number, stream = 0) {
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

const lane = (page: Page, name: string) => page.getByRole('group', { name });
const addAudio = (page: Page, name: string) => page.getByLabel('Añadir audio').setInputFiles(media(name));
/** Los tonos de ffmpeg tienen amplitud 1/8. */
const TONE = 0.125;

test.beforeEach(({ page }) => useDownloads(page));

test('mezcla música con el audio del video, con volumen y entrada propios', async ({ page }, info) => {
  await openFile(page, 'horizontal.mp4');
  await addAudio(page, 'musica.flac');
  const music = lane(page, 'musica.flac');
  await music.getByLabel('Entra en').fill('1');
  await music.getByLabel('Desde el').fill('2.5');
  await music.getByLabel('Volumen').fill('0.5');
  await lane(page, 'Audio del video').getByLabel('Volumen').fill('0.8');

  const path = await exportVideo(page, info);
  const { streams, format } = probe(path);
  expect(streams.map(({ codec_name }) => codec_name)).toEqual(['h264', 'aac']);
  expect(Math.abs(Number(format.duration) - 3)).toBeLessThan(0.1);
  // El original suena todo el tiempo; la música, de 1 a 2,5 s: después se acaba.
  expect(level(path, 440, 0.2, 2.8)).toBeCloseTo(TONE * 0.8, 2);
  expect(level(path, 2000, 0.1, 0.9)).toBeLessThan(0.002);
  expect(level(path, 2000, 1.1, 2.4)).toBeCloseTo(TONE * 0.5, 2);
  expect(level(path, 2000, 2.6, 2.9)).toBeLessThan(0.002);
});

test('elige entre las pistas de audio del video y las exporta separadas', async ({ page }, info) => {
  await openFile(page, 'dos-audios.mkv');
  await expect(lane(page, 'español').getByRole('checkbox')).toBeChecked();
  const comments = lane(page, 'Comentarios');
  await expect(comments.getByRole('checkbox')).not.toBeChecked();
  await expect(comments).toContainText('No suena aquí');
  await comments.getByRole('checkbox').check();
  await addAudio(page, 'musica.flac');
  await page.getByLabel('Pistas separadas').check();

  const path = await exportVideo(page, info);
  const audio = probe(path).streams.filter(({ codec_type }) => codec_type === 'audio');
  expect(audio).toHaveLength(3);
  for (const [stream, frequency] of [440, 880, 2000].entries()) {
    expect(level(path, frequency, 0.2, 2.8, stream)).toBeCloseTo(TONE, 2);
    for (const other of [440, 880, 2000]) if (other !== frequency) expect(level(path, other, 0.2, 2.8, stream)).toBeLessThan(0.002);
  }
});

test('sustituye el audio original y también puede exportar sin sonido', async ({ page }, info) => {
  await page.goto('/');
  // El video y su música, elegidos a la vez.
  await page.getByLabel('Elige un video o un audio').setInputFiles([media('musica.flac'), media('sin-audio.mp4')]);
  await expect(page.getByTestId('file-name')).toHaveText('sin-audio.mp4');
  await expect(lane(page, 'musica.flac')).toBeVisible();
  const path = await exportVideo(page, info);
  expect(level(path, 2000, 0.2, 2.8)).toBeCloseTo(TONE, 2);

  await page.getByRole('button', { name: 'Quitar musica.flac' }).click();
  await expect(page.getByText('se exportará sin sonido')).toBeVisible();
  await openFile(page, 'horizontal.mp4');
  await lane(page, 'Audio del video').getByRole('checkbox').uncheck();
  expect(probe(await exportVideo(page, info)).streams.map(({ codec_name }) => codec_name)).toEqual(['h264']);
});

test('la vista previa reproduce la música a la vez que el video', async ({ page }) => {
  await openFile(page, 'horizontal.mp4');
  await addAudio(page, 'musica.flac');
  await page.getByLabel('Inicio', { exact: true }).fill('2');
  const music = lane(page, 'musica.flac');
  await music.getByLabel('Entra en').fill('0.5');
  await music.getByLabel('Volumen').fill('0.4');
  await page.getByRole('button', { name: 'Escuchar el corte' }).click();
  const state = () =>
    page.evaluate(() => {
      const video = document.querySelector('video')!;
      const audio = document.querySelector('audio')!;
      return { gap: video.currentTime - 2.5 - audio.currentTime, paused: audio.paused, time: audio.currentTime, volume: audio.volume };
    });
  await expect.poll(async () => (await state()).time).toBeGreaterThan(0.5);
  const playing = await state();
  expect(playing.paused).toBe(false);
  expect(Math.abs(playing.gap)).toBeLessThan(0.2);
  expect(playing.volume).toBeCloseTo(0.4);
  // Al exportar solo audio vuelve a sonar el original; al volver a video se conserva la mezcla.
  await lane(page, 'Audio del video').getByRole('checkbox').uncheck();
  const muted = () => page.evaluate(() => document.querySelector('video')!.muted);
  await expect.poll(muted).toBe(true);
  await page.getByLabel('Formato').selectOption('mp3');
  await expect.poll(muted).toBe(false);
  await page.getByLabel('Formato').selectOption('mp4');
  await expect.poll(muted).toBe(true);
  expect((await state()).volume).toBeCloseTo(0.4);
  await page.getByRole('button', { name: 'Pausar' }).click();
  await expect.poll(async () => (await state()).paused).toBe(true);
});
