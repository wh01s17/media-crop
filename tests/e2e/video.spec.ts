import { spawnSync } from 'node:child_process';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { media, openFile, probe, useDownloads } from './helpers';

type Rect = { x: number; y: number; width: number; height: number };

const frame = (page: Page) =>
  page.getByTestId('crop').evaluate((element): Rect => {
    const { left, top, width, height } = (element as HTMLElement).style;
    const [x, y, w, h] = [left, top, width, height].map((value) => Number.parseFloat(value) / 100);
    return { x: x!, y: y!, width: w!, height: h! };
  });

async function drag(page: Page, name: string, dx: number, dy: number) {
  // Al elegir un formato la página puede haberse desplazado.
  await page.evaluate(() => scrollTo(0, 0));
  const box = (await page.getByRole('button', { name }).boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  await page.mouse.up();
}

async function exportVideo(page: Page, info: TestInfo) {
  await page.getByLabel('Inicio', { exact: true }).fill('1');
  await page.getByLabel('Fin', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Exportar' }).click();
  const link = page.getByRole('link', { name: /Descargar/ });
  await expect(link).toBeVisible({ timeout: 60_000 });
  const download = page.waitForEvent('download');
  await link.click();
  const path = info.outputPath('salida.mp4');
  await (await download).saveAs(path);
  return path;
}

/** Parecido (0 a 1) entre el primer fotograma exportado y ese recorte hecho por ffmpeg sobre el original. */
function similarity(output: string, original: string, rect: Rect, size: { width: number; height: number }) {
  const [image] = probe(output).streams;
  const crop = [
    Math.round(rect.width * size.width),
    Math.round(rect.height * size.height),
    Math.round(rect.x * size.width),
    Math.round(rect.y * size.height),
  ].join(':');
  const filter = `[1:v]crop=${crop}:exact=1,scale=${image!.width}:${image!.height},setpts=0[a];[0:v]setpts=0[b];[b][a]ssim`;
  const { stderr } = spawnSync(
    'ffmpeg',
    ['-nostdin', '-i', output, '-ss', '1', '-i', original, '-filter_complex', filter, '-frames:v', '1', '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  return Number(/All:([\d.]+)/.exec(stderr)![1]);
}

test.beforeEach(({ page }) => useDownloads(page));

for (const [file, size] of [
  ['horizontal.mp4', { width: 1920, height: 1080 }],
  ['rotado.mp4', { width: 1080, height: 1920 }],
] as const) {
  test(`exporta lo que muestra el marco en ${file}`, async ({ page }, info) => {
    await openFile(page, file);
    await page.getByText('Cuadrado').click();
    await drag(page, 'Esquina inferior derecha', -60, -60);
    // Separado de los bordes, para poder compararlo con recortes vecinos.
    await drag(page, 'Marco de recorte', 25, 25);
    const rect = await frame(page);
    expect((rect.width * size.width) / (rect.height * size.height)).toBeCloseTo(1, 3);

    const path = await exportVideo(page, info);
    const { streams, format } = probe(path);
    expect([streams[0]!.width, streams[0]!.height]).toEqual([1080, 1080]);
    expect(Math.abs(Number(format.duration) - 1)).toBeLessThan(0.1);
    const at = (dx: number, dy: number) =>
      similarity(path, media(file), { ...rect, x: rect.x + dx / size.width, y: rect.y + dy / size.height }, size);
    const match = at(0, 0);
    expect(match).toBeGreaterThan(0.85);
    // Bastan 3 píxeles de desvío en cualquier dirección para parecerse menos.
    const neighbours = [at(3, 0), at(-3, 0), at(0, 3), at(0, -3)];
    for (const value of neighbours) expect(value).toBeLessThan(match);
  });
}

test('el formato libre exporta el tamaño del marco', async ({ page }, info) => {
  await openFile(page, 'horizontal.mp4');
  await page.getByText('Libre', { exact: true }).click();
  await expect(page.getByTestId('output-size')).toHaveText('Se exporta a 1920×1080');
  await drag(page, 'Lado derecho', -150, 0);
  const text = (await page.getByTestId('output-size').textContent())!;
  const [, width, height] = /(\d+)×(\d+)/.exec(text)!.map(Number);
  expect(height).toBe(1080);
  expect(width).toBeLessThan(1800);
  const { streams } = probe(await exportVideo(page, info));
  expect([streams[0]!.width, streams[0]!.height]).toEqual([width, height]);
});

test('el marco se maneja con teclado, toques y botones', async ({ page }) => {
  await openFile(page, 'horizontal.mp4');
  const handle = page.getByTestId('crop');
  const start = await frame(page);
  await handle.press('Shift+ArrowRight');
  expect((await frame(page)).x).toBeCloseTo(start.x + 0.05);
  await page.getByRole('button', { name: 'Esquina superior izquierda' }).press('Shift+ArrowDown');
  const smaller = await frame(page);
  expect(smaller.height).toBeCloseTo(0.95);
  await page.getByRole('button', { name: 'Reducir el marco' }).click();
  expect((await frame(page)).height).toBeCloseTo(0.855);

  await page.evaluate(() => scrollTo(0, 0));
  const video = (await page.locator('video').boundingBox())!;
  await page.mouse.click(video.x + 5, video.y + video.height / 2);
  expect((await frame(page)).x).toBe(0);
  await page.getByRole('button', { name: 'Centrar' }).click();
  expect(await frame(page)).toEqual(start);
});

test('avisa de la duración y de la pérdida de nitidez', async ({ page }) => {
  await openFile(page, 'largo.mp4');
  await expect(page.getByRole('note')).toContainText('clips de 60 s');
  await expect(page.getByTestId('output-size')).toContainText('pierde nitidez');
  await page.getByRole('group', { name: 'Redes sociales' }).getByText('Reels').click();
  await expect(page.getByRole('note')).toBeHidden();
  await page.getByLabel('Formato').selectOption('mp3');
  await expect(page.getByTestId('crop')).toBeHidden();
});

test('en móvil el video cabe y el marco no desborda la página', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFile(page, 'horizontal.mp4');
  await expect(page.getByTestId('crop')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('un formato clásico mantiene la proporción y no amplía la imagen', async ({ page }, info) => {
  await openFile(page, 'horizontal.mp4');
  await page.getByRole('radio', { name: '4:3' }).check({ force: true });
  const output = page.getByTestId('output-size');
  await expect(output).toHaveText('Se exporta a 1440×1080');
  await drag(page, 'Esquina inferior derecha', -80, -60);
  const { width, height } = await frame(page);
  expect((width * 1920) / (height * 1080)).toBeCloseTo(4 / 3, 3);
  await expect(output).not.toContainText('nitidez');
  const [, w, h] = /(\d+)×(\d+)/.exec((await output.textContent())!)!.map(Number);
  const { streams } = probe(await exportVideo(page, info));
  expect([streams[0]!.width, streams[0]!.height]).toEqual([w, h]);
});

test('los controles reproducen el video entero, sin detenerse en el corte', async ({ page }) => {
  await openFile(page, 'horizontal.mp4');
  await page.getByLabel('Fin', { exact: true }).fill('1');
  await page.getByLabel('Fin', { exact: true }).press('Enter');
  const time = () => page.evaluate(() => document.querySelector('video')!.currentTime);
  const position = page.getByLabel('Posición del video');
  await page.getByRole('button', { name: 'Reproducir el video' }).click();
  await expect.poll(time).toBeGreaterThan(1.5);
  await page.getByRole('button', { name: 'Pausar el video' }).click();
  expect(Number(await position.inputValue())).toBeCloseTo(await time(), 1);

  await position.fill('5.5');
  expect(await time()).toBeCloseTo(5.5, 1);
  await page.getByRole('button', { name: 'Reproducir el video' }).click();
  // Al llegar al final se detiene y vuelve a empezar desde el principio.
  await expect.poll(() => page.evaluate(() => document.querySelector('video')!.ended)).toBe(true);
  await page.getByRole('button', { name: 'Reproducir el video' }).click();
  await expect.poll(time).toBeLessThan(2);
  await page.getByRole('button', { name: 'Pausar el video' }).click();

  // El botón de la línea de tiempo sí se limita al corte.
  await page.getByRole('button', { name: 'Reproducir el corte' }).click();
  await expect(page.getByRole('button', { name: 'Reproducir el corte' })).toBeVisible();
  await expect.poll(time).toBeCloseTo(1, 1);
});
