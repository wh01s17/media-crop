import { spawnSync } from 'node:child_process';
import { copyFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { media, openFile, probe, temporaryNames, useDownloads } from './helpers';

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

/** Parecido (0 a 1) del primer fotograma de `output`, filtrado, con el de `reference`. */
function similarity(output: string, filter: string, reference: string[], referenceFilter = 'null') {
  const graph = `[0:v]${filter},setpts=0[a];[1:v]${referenceFilter},setpts=0[b];[a][b]ssim`;
  const { stderr } = spawnSync(
    'ffmpeg',
    ['-nostdin', '-i', output, ...reference, '-filter_complex', graph, '-frames:v', '1', '-f', 'null', '-'],
    { encoding: 'utf8' },
  );
  return Number(/All:([\d.]+)/.exec(stderr)![1]);
}

test.beforeEach(({ page }) => useDownloads(page));

for (const { file, preset, size, image } of [
  { file: 'horizontal.mp4', preset: '4:3', size: [1920, 1440], image: '1920:1080:0:180' },
  { file: 'rotado.mp4', preset: '3:4', size: [1440, 1920], image: '1080:1920:180:0' },
]) {
  test(`ajusta ${file} entero sobre fondo difuminado, igual que la vista previa`, async ({ page }, info) => {
    await openFile(page, file);
    await page.getByRole('radio', { name: preset }).check({ force: true });
    await page.getByRole('radio', { name: 'Fondo difuminado' }).check({ force: true });
    await expect(page.getByTestId('output-size')).toHaveText(`Se exporta a ${size.join('×')}`);
    await expect(page.getByTestId('crop')).toBeHidden();

    // Fotograma del segundo 1 en la vista previa, que es el primero exportado.
    await page.evaluate(async () => {
      const video = document.querySelector('video')!;
      const shown = new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }));
      video.currentTime = 1.001;
      await shown;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    const url = await page.getByTestId('fit').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
    const preview = info.outputPath('vista.png');
    writeFileSync(preview, Buffer.from(url.split(',')[1]!, 'base64'));

    const path = await exportVideo(page, info);
    const { streams, format } = probe(path);
    expect([streams[0]!.width, streams[0]!.height]).toEqual(size);
    expect(Math.abs(Number(format.duration) - 1)).toBeLessThan(0.1);

    // La imagen central es la original, sin escalar.
    expect(similarity(path, `crop=${image}`, ['-ss', '1', '-i', media(file)])).toBeGreaterThan(0.9);
    const { width, height } = probe(preview).streams[0]!;
    const small = `scale=${width}:${height}:flags=area`;
    expect(similarity(path, `${small},format=yuv444p`, ['-i', preview], 'format=yuv444p')).toBeGreaterThan(0.9);
    // El fondo tiene color y es suave: apenas cambia al difuminarlo más.
    const strip = `crop=${file === 'rotado.mp4' ? '160:1920:0:0' : '1920:160:0:0'}`;
    expect(similarity(path, strip, ['-i', path], `${strip},gblur=sigma=6`)).toBeGreaterThan(0.97);
    expect(similarity(path, strip, ['-i', path], `${strip},drawbox=c=black:t=fill`)).toBeLessThan(0.8);
  });
}

test('la elección de encuadre se conserva entre formatos, salvo en libre', async ({ page }) => {
  await openFile(page, 'horizontal.mp4');
  await page.getByRole('radio', { name: 'Fondo difuminado' }).check({ force: true });
  await expect(page.getByTestId('fit')).toBeVisible();
  await expect(page.getByTestId('output-size')).toHaveText('Se exporta a 1080×1920');
  await page.getByText('Libre', { exact: true }).click();
  await expect(page.getByTestId('crop')).toBeVisible();
  await expect(page.getByTestId('fit')).toBeHidden();
  await page.getByText('Cuadrado').click();
  await expect(page.getByTestId('fit')).toBeVisible();
  await page.getByLabel('Formato').selectOption('mp3');
  await expect(page.getByTestId('fit')).toBeHidden();
});

test('dos pestañas no se borran los temporales, y los de una cerrada se limpian', async ({ page, context }) => {
  await openFile(page, 's16.wv');
  const [first] = await temporaryNames(page);
  const other = await context.newPage();
  await useDownloads(other);
  await openFile(other, 's24.wv');
  expect(await temporaryNames(other)).toHaveLength(2);

  await page.getByLabel('Formato').selectOption('flac');
  await page.getByRole('button', { name: 'Exportar' }).click();
  await expect(page.getByRole('link', { name: /Descargar/ })).toBeVisible();

  await page.close();
  await other.reload();
  await expect.poll(() => temporaryNames(other)).toEqual([]);
  expect(first).toBeTruthy();
});

test('explica que el archivo ha cambiado o que falta espacio', async ({ page, context }, info) => {
  const copy = info.outputPath('copia.mp4');
  copyFileSync(media('largo.mp4'), copy);
  await page.goto('/');
  await page.getByLabel('Elige un video o un audio').setInputFiles(copy);
  await expect(page.getByText('Dibujando la onda')).toBeHidden();
  await expect(page.getByTestId('file-name')).toBeVisible();
  writeFileSync(copy, 'otro contenido');
  await page.getByRole('button', { name: 'Exportar' }).click();
  await expect(page.getByRole('alert')).toContainText('se ha movido, cambiado o borrado');

  const session = await context.newCDPSession(page);
  await session.send('Storage.overrideQuotaForOrigin', { origin: 'http://localhost:4173', quotaSize: 1000 });
  await page.reload();
  await page.getByLabel('Elige un video o un audio').setInputFiles(media('tono.dsf'));
  await expect(page.getByRole('alert')).toContainText('No hay espacio suficiente');
});
