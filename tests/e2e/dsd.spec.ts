import { execFileSync } from 'node:child_process';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { openFile, probe, useDownloads } from './helpers';

const samples = (path: string, range: string[] = []) => {
  const raw = execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', path, ...range, '-f', 'f32le', '-'], {
    maxBuffer: 1 << 28,
  });
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
};

const rms = (data: Float32Array) => Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length);

async function download(page: Page, info: TestInfo, button: string | RegExp, name: string) {
  await page.getByRole('button', { name: button, exact: typeof button === 'string' }).click();
  const link = page.getByRole('link', { name: /Descargar/ });
  await expect(link).toBeVisible({ timeout: 30_000 });
  const pending = page.waitForEvent('download');
  await link.click();
  const path = info.outputPath(name);
  await (await pending).saveAs(path);
  return path;
}

const cueSheet = {
  name: 'tono.cue',
  mimeType: 'text/plain',
  buffer: Buffer.from(
    'FILE "tono.dsf" WAVE\nTRACK 01 AUDIO\nTITLE "Uno"\nINDEX 01 00:00:00\nTRACK 02 AUDIO\nTITLE "Dos"\nINDEX 01 00:02:13\n',
  ),
};

test.beforeEach(({ page }) => useDownloads(page));

for (const container of ['dsf', 'dff']) {
  for (const format of ['flac', 'wv', 'wav']) {
    test(`${container} a ${format} corta en el punto exacto`, async ({ page }, info) => {
      await openFile(page, `tono.${container}`);
      await expect(page.getByText('No es una copia exacta')).toBeVisible();
      await expect(page.getByLabel('Formato')).toHaveValue('flac');
      await page.getByLabel('Inicio', { exact: true }).fill('1.5');
      await page.getByLabel('Fin', { exact: true }).fill('3');
      await page.getByLabel('Formato').selectOption(format);
      const path = await download(page, info, 'Exportar', `salida.${format}`);

      const stream = probe(path).streams[0]!;
      expect(Number(stream.sample_rate)).toBe(88_200);
      expect(Number(stream.bits_per_raw_sample || stream.bits_per_sample)).toBe(24);
      const data = samples(path);
      expect(data).toHaveLength(1.5 * 88_200 * 2);
      let error = 0;
      for (let i = 0; i < data.length / 2; i++) {
        const time = 2 * Math.PI * (1.5 + i / 88_200);
        error = Math.max(
          error,
          Math.abs(data[2 * i]! - 0.5 * Math.sin(1000 * time)),
          Math.abs(data[2 * i + 1]! - 0.25 * Math.sin(440 * time)),
        );
      }
      expect(error).toBeLessThan(0.02);

      const original = samples(`tests/fixtures/media/tono.${container}`, ['-ss', '1.5', '-t', '1.5']);
      expect(Math.abs(20 * Math.log10(rms(data) / rms(original)))).toBeLessThan(0.1);
    });
  }
}

test('cambiar la frecuencia conserva el corte, el CUE y los títulos', async ({ page }, info) => {
  // Sin selector de carpetas las pistas se descargan en un ZIP.
  await page.addInitScript(() => Reflect.deleteProperty(window, 'showDirectoryPicker'));
  await openFile(page, 'tono.dsf');
  await page.getByLabel('Añadir CUE').setInputFiles(cueSheet);
  await page.getByLabel('Título de la pista 2').fill('Editada');
  await page.getByLabel('Inicio', { exact: true }).fill('1');
  await page.getByLabel('Inicio', { exact: true }).press('Tab');
  await page.getByLabel('Frecuencia de conversión').selectOption('176400');
  await expect(page.getByLabel('Título de la pista 2')).toHaveValue('Editada', { timeout: 30_000 });
  await expect(page.getByLabel('Inicio', { exact: true })).toHaveValue('0:01.000');

  const zip = await download(page, info, /Exportar 2 pistas/, 'pistas.zip');
  const folder = info.outputPath('pistas');
  execFileSync('unzip', ['-q', zip, '-d', folder]);
  const files = execFileSync('find', [folder, '-name', '*.flac'], { encoding: 'utf8' }).trim().split('\n').sort();
  expect(files).toHaveLength(2);
  expect(files[1]).toContain('Editada');
  expect(files.map((file) => Number(probe(file).streams[0]!.sample_rate))).toEqual([176_400, 176_400]);
  const total = files.reduce((sum, file) => sum + samples(file).length / 2, 0);
  expect(total).toBe(Math.floor((6 * 2_822_400 + 1000) / 16));
});

test('baja el volumen si el original supera el máximo de PCM', async ({ page }, info) => {
  await openFile(page, 'fuerte.dsf');
  await expect(page.getByText('supera el volumen máximo')).toBeVisible();
  const data = samples(await download(page, info, 'Exportar', 'salida.flac'));
  const peak = data.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  expect(peak).toBeGreaterThan(0.999);
  // La meseta de la onda queda por debajo de los picos; con recorte valdría 1.
  const plateau = data.map(Math.abs).sort()[data.length / 2]!;
  expect(plateau).toBeGreaterThan(0.7);
  expect(plateau).toBeLessThan(0.97);
});

for (const format of ['mp3', 'm4a']) {
  test(`DSD a ${format} baja a 44,1 kHz`, async ({ page }, info) => {
    await openFile(page, 'tono.dsf');
    await page.getByLabel('Formato').selectOption(format);
    const { streams, format: container } = probe(await download(page, info, 'Exportar', `salida.${format}`));
    expect(Number(streams[0]!.sample_rate)).toBe(44_100);
    expect(Math.abs(Number(container.duration) - 6)).toBeLessThan(0.1);
  });
}

test('explica que la compresión DST no se admite', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Elige un video o un audio').setInputFiles('tests/fixtures/media/dst.dff');
  await expect(page.getByRole('alert')).toContainText('DST');
});
