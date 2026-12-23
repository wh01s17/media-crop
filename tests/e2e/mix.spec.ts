import { execFileSync } from 'node:child_process';
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';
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
  await music.getByLabel('Entra en').fill('2');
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
  await music.getByLabel('Entra en').fill('2.5');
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

/** Arrastra desde un punto relativo del elemento, en fracciones del ancho de la tira. */
async function drag(page: Page, target: Locator, distance: number, grabAt = 0.5) {
  const width = (await target.locator('xpath=ancestor-or-self::*[@data-testid="lane-strip" or @title][1]').boundingBox())!.width;
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const [x, y] = [box.x + box.width * grabAt, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + distance * width, y, { steps: 8 });
  await page.mouse.up();
}

const seconds = async (field: Locator) => {
  const [minutes, rest] = (await field.inputValue()).split(':');
  return Number(minutes) * 60 + Number(rest);
};

test('la línea de tiempo coloca y recorta la música arrastrando', async ({ page }, info) => {
  await openFile(page, 'horizontal.mp4');
  await addAudio(page, 'melodia.flac');
  const music = lane(page, 'melodia.flac');
  const [at, from, to] = ['Entra en', 'Desde el', 'Hasta el'].map((name) => music.getByLabel(name)) as [Locator, Locator, Locator];
  const slider = (name: string) => music.getByRole('slider', { name: `${name} melodia.flac`, exact: true });
  // Al añadirla ocupa todo el video, aunque la canción sea más larga.
  const duration = await seconds(to);
  expect(duration).toBeCloseTo(6, 1);

  // La tira está alineada con la onda del video.
  const strip = (await music.getByTestId('lane-strip').boundingBox())!;
  const main = (await page.getByLabel('Línea de tiempo').locator('canvas').boundingBox())!;
  expect(strip.x).toBeCloseTo(main.x, 0);
  expect(strip.width).toBeCloseTo(main.width, 0);

  await drag(page, slider('Final de'), -0.5);
  expect(await seconds(to)).toBeCloseTo(duration / 2, 1);
  await drag(page, slider('Posición de'), 0.3);
  expect(await seconds(at)).toBeCloseTo(duration * 0.3, 1);
  expect(await seconds(from)).toBe(0);
  await drag(page, slider('Principio de'), 0.1);
  expect(await seconds(at)).toBeCloseTo(duration * 0.4, 1);
  expect(await seconds(from)).toBeCloseTo(duration * 0.1, 1);
  // Se pega al extremo del video.
  await drag(page, slider('Posición de'), -0.395);
  expect(await seconds(at)).toBe(0);
  await slider('Posición de').press('Shift+ArrowRight');
  await slider('Posición de').press('Shift+ArrowRight');
  expect(await seconds(at)).toBe(2);

  // La otra mitad de la canción, con otro tono.
  await drag(page, slider('Parte que suena de'), 0.6, (await seconds(from)) / 20 + 0.05);
  const [first, last] = [await seconds(from), await seconds(to)];
  expect(first).toBeCloseTo(12.6, 0);
  expect(last - first).toBeCloseTo(duration * 0.4, 1);

  // El corte va de 1 a 4 s: la música entra en su segundo 1.
  const path = await exportVideo(page, info);
  expect(level(path, 3000, 0.1, 0.9)).toBeLessThan(0.002);
  expect(level(path, 3000, 1.1, 2.9)).toBeCloseTo(TONE, 2);
  expect(level(path, 1000, 0.1, 2.9)).toBeLessThan(0.002);
});

test('el zoom es común y la onda de cada audio se dibuja', async ({ page }) => {
  await openFile(page, 'horizontal.mp4');
  await addAudio(page, 'melodia.flac');
  const music = lane(page, 'melodia.flac');
  const end = music.getByRole('slider', { name: 'Final de melodia.flac' });
  await music.getByLabel('Hasta el').fill('1.5');
  await music.getByLabel('Hasta el').press('Enter');
  const x = async () => ((await end.boundingBox())!.x);
  const before = await x();
  await page.getByRole('button', { name: 'Acercar' }).click();
  expect(await x()).toBeGreaterThan(before + 100);

  const painted = () =>
    music.getByTestId('lane-strip').locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
      const { data } = canvas.getContext('2d')!.getImageData(Math.round(canvas.width / 10), 0, 1, canvas.height);
      return data.filter((value, i) => i % 4 === 3 && value > 0).length;
    });
  await expect.poll(painted).toBeGreaterThan(4);
  const loud = await painted();
  await music.getByLabel('Volumen').fill('0.3');
  await expect.poll(painted).toBeLessThan(loud);
});
