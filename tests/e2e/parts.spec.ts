import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { level, media, openFile, probe, temporaryNames, withoutPickers } from './helpers';

async function exportParts(page: Page, info: TestInfo, count: number, folder: string) {
  await page.getByRole('button', { name: `Exportar ${count} partes` }).click();
  const link = page.getByRole('link', { name: `Descargar ${folder}.zip` });
  await expect(link).toBeVisible({ timeout: 80_000 });
  const download = page.waitForEvent('download');
  await link.click();
  const zip = info.outputPath('partes.zip');
  await (await download).saveAs(zip);
  const target = info.outputPath('partes');
  mkdirSync(target);
  execFileSync('bsdtar', ['-xf', zip, '-C', target]);
  return readdirSync(join(target, folder))
    .sort()
    .map((name) => join(target, folder, name));
}

const duration = (path: string) => Number(probe(path).format.duration);

test('divide un video largo en stories de 60 s', async ({ page }, info) => {
  await withoutPickers(page);
  await openFile(page, 'largo.mp4');
  await page.getByRole('note').getByRole('button', { name: 'Dividir en 2 partes' }).click();
  await expect(page.getByRole('note')).toBeHidden();
  await expect(page.getByRole('radio', { name: 'Stories Cada 1:00' })).toBeChecked();
  await expect(page.getByRole('list', { name: 'Partes' }).getByRole('listitem')).toHaveCount(2);

  const paths = await exportParts(page, info, 2, 'largo - partes');
  expect(paths.map((path) => path.split('/').at(-1))).toEqual(['largo - parte 01.mp4', 'largo - parte 02.mp4']);
  expect(duration(paths[0]!)).toBeLessThan(60.05);
  expect(duration(paths[0]!)).toBeGreaterThan(59.9);
  expect(Math.abs(duration(paths[1]!) - 5)).toBeLessThan(0.1);
  for (const path of paths) expect([probe(path).streams[0]!.width, probe(path).streams[0]!.height]).toEqual([1080, 1920]);
  // Solo queda el ZIP, hasta la próxima exportación.
  expect(await temporaryNames(page)).toHaveLength(1);
});

test('corte libre: se añaden, mueven y quitan cortes, y la música sigue entre partes', async ({ page }, info) => {
  await withoutPickers(page);
  await openFile(page, 'horizontal.mp4');
  await page.getByLabel('Añadir audio').setInputFiles(media('melodia.flac'));
  // Cambia de tono en el segundo 2 del video.
  const music = page.getByRole('group', { name: 'melodia.flac' });
  await music.getByLabel('Desde el').fill('8');
  await music.getByLabel('Desde el').press('Enter');
  await page.getByRole('group', { name: 'Audio del video' }).getByRole('checkbox').uncheck();

  await page.getByRole('radio', { name: 'Corte libre' }).check({ force: true });
  // Empieza con un corte en el medio, listo para arrastrar.
  await expect(page.getByRole('slider', { name: 'Corte 1' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Exportar 2 partes' })).toBeVisible();
  const every = page.getByLabel('Cortar cada');
  await every.fill('2');
  await every.press('Enter');
  const parts = page.getByRole('list', { name: 'Partes' }).getByRole('listitem');
  await expect(parts).toHaveCount(3);
  await page.getByRole('button', { name: 'Quitar el corte entre las partes 2 y 3' }).click();
  await expect(parts).toHaveCount(2);

  const cut = page.getByRole('slider', { name: 'Corte 1' });
  const strip = (await page.getByLabel('Línea de tiempo').locator('canvas').boundingBox())!;
  const box = (await cut.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(strip.x + strip.width / 2, box.y + 60, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Number(await cut.getAttribute('aria-valuenow'))).toBeCloseTo(3, 1);

  // Con el cabezal en 0, donde no cabe, corta por la mitad de la parte más larga.
  const add = page.getByRole('button', { name: 'Añadir un corte' });
  await add.click();
  await expect(parts).toHaveCount(3);
  await page.getByRole('button', { name: 'Quitar el corte entre las partes 1 y 2' }).click();
  await expect(parts).toHaveCount(2);
  await page.mouse.click(strip.x + strip.width * 0.75, strip.y + 20);
  await add.click();
  await expect(parts).toHaveCount(3);

  const paths = await exportParts(page, info, 3, 'horizontal - partes');
  const lengths = paths.map(duration);
  [3, 1.5, 1.5].forEach((expected, i) => expect(Math.abs(lengths[i]! - expected)).toBeLessThan(0.12));
  expect(level(paths[0]!, 1000, 0.1, 1.9)).toBeCloseTo(0.125, 2);
  expect(level(paths[0]!, 3000, 2.1, 2.9)).toBeCloseTo(0.125, 2);
  for (const path of paths.slice(1)) {
    expect(level(path, 3000, 0.1, 1.3)).toBeCloseTo(0.125, 2);
    expect(level(path, 1000, 0.1, 1.3)).toBeLessThan(0.002);
  }
});

test('escuchar una parte se detiene en su final, y se guarda en una carpeta', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { showDirectoryPicker: () => navigator.storage.getDirectory() });
  });
  await openFile(page, 'horizontal.mp4');
  await page.getByLabel('Fin', { exact: true }).fill('2');
  await page.getByRole('radio', { name: 'Corte libre' }).check({ force: true });
  await page.getByLabel('Cortar cada').fill('1');
  await page.getByLabel('Cortar cada').press('Enter');
  await page.getByRole('button', { name: 'Reproducir la parte 1' }).click();
  await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reproducir el corte' })).toBeVisible();
  expect(await page.evaluate(() => document.querySelector('video')!.currentTime)).toBeCloseTo(1, 1);

  const button = page.getByRole('button', { name: 'Exportar 2 partes' });
  await button.click();
  await expect(page.getByRole('status')).toContainText('2 videos en la carpeta horizontal - partes', { timeout: 40_000 });
  await button.click();
  const dialog = page.getByRole('dialog', { name: '¿Reemplazar archivos?' });
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toBeHidden();
});
