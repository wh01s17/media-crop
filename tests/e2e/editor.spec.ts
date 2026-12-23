import { expect, test } from '@playwright/test';
import { openFile } from './helpers';

test('ajusta el corte con ratón, teclado y campos', async ({ page }) => {
  await openFile(page, 's16.flac');
  const start = page.getByLabel('Inicio', { exact: true });
  const end = page.getByLabel('Fin', { exact: true });
  await expect(end).toHaveValue('0:12.000');

  const handle = page.getByRole('slider', { name: 'Tirador de inicio' });
  const strip = (await page.locator('canvas').boundingBox())!;
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(strip.x + strip.width / 4, box.y + 50, { steps: 4 });
  await page.mouse.up();
  await expect(start).toHaveValue('0:03.000');

  await handle.press('ArrowRight');
  await handle.press('Shift+ArrowRight');
  await expect(start).toHaveValue('0:04.010');

  await end.fill('0:08,5');
  await end.press('Tab');
  await expect(page.getByTestId('length')).toHaveText('Dura 0:04.490');

  await end.fill('nada');
  await end.press('Tab');
  await expect(end).toHaveAttribute('aria-invalid', 'true');

  await end.fill('2');
  await end.press('Tab');
  await expect(page.getByRole('button', { name: 'Exportar' })).toBeDisabled();
});

for (const file of ['s16.wv', 'horizontal.mp4']) {
  test(`reproduce solo el corte de ${file}`, async ({ page }) => {
    await openFile(page, file);
    await page.getByLabel('Inicio', { exact: true }).fill('2');
    await page.getByLabel('Fin', { exact: true }).fill('2.6');
    await page.getByRole('button', { name: /^(Reproducir|Escuchar) el corte$/ }).click();
    await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Reproducir|Escuchar) el corte$/ })).toBeVisible();
    const time = await page.locator('audio, video').evaluate((element) => (element as HTMLMediaElement).currentTime);
    expect(Math.abs(time - 2.6)).toBeLessThan(0.05);
  });
}

test('marca inicio y fin con I y O', async ({ page }) => {
  await openFile(page, 's16.wav');
  const strip = (await page.locator('canvas').boundingBox())!;
  await page.mouse.click(strip.x + strip.width / 2, strip.y + 60);
  await page.keyboard.press('i');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('o');
  await expect(page.getByTestId('length')).toHaveText('Dura 0:01.000');
});

/** Sustituye el selector del sistema por un archivo real en el almacenamiento del navegador. */
const fakePicker = () => {
  Object.assign(window, {
    showSaveFilePicker: async ({ suggestedName }: { suggestedName: string }) =>
      (await navigator.storage.getDirectory()).getFileHandle(suggestedName, { create: true }),
  });
};
const savedSize = async (name: string) => {
  try {
    const root = await navigator.storage.getDirectory();
    return (await (await root.getFileHandle(name)).getFile()).size;
  } catch {
    return null;
  }
};

test('guarda directo en el archivo elegido', async ({ page }) => {
  await page.addInitScript(fakePicker);
  await openFile(page, 's16.flac');
  await page.getByLabel('Fin', { exact: true }).fill('1');
  await page.getByLabel('Formato').selectOption('wav');
  await page.getByRole('button', { name: 'Exportar' }).click();
  await expect(page.getByRole('status')).toHaveText('Guardado como s16-recorte.wav');
  expect(await page.evaluate(savedSize, 's16-recorte.wav')).toBeGreaterThan(176_400);
});

test('al cancelar no deja un archivo vacío', async ({ page }) => {
  await page.addInitScript(fakePicker);
  await openFile(page, 'horizontal.mp4');
  await page.getByRole('button', { name: 'Exportar' }).click();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByRole('button', { name: 'Exportar' })).toBeEnabled();
  await expect(page.getByRole('alert')).toBeHidden();
  expect(await page.evaluate(savedSize, 'horizontal-recorte.mp4')).toBeNull();
});

test('explica que un archivo no se reconoce', async ({ page }) => {
  await page.goto('/');
  const file = { name: 'notas.txt', mimeType: 'text/plain', buffer: Buffer.from('hola, esto no es un audio') };
  await page.getByLabel('Elige un video o un audio').setInputFiles(file);
  await expect(page.getByRole('alert')).toContainText('No se reconoce este archivo');
  await expect(page.getByLabel('Elige un video o un audio')).toBeAttached();
});
