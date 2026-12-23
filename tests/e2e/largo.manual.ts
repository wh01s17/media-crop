// Criterio de la fase 1: una hora de audio. Tarda y ocupa mucho disco, por eso no entra en `pnpm test`.
// LARGO=/ruta/hora.flac FORMATO=wav pnpm exec playwright test -c playwright.largo.config.ts
import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { useDownloads } from './helpers';

test('una hora de audio sin congelar la página', async ({ page }, info) => {
  const format = process.env.FORMATO ?? 'flac';
  await useDownloads(page);
  await page.goto('/');
  await page.evaluate(() => {
    let last = performance.now();
    Object.assign(window, { longest: 0 });
    const tick = () => {
      const now = performance.now();
      Object.assign(window, { longest: Math.max((window as unknown as { longest: number }).longest, now - last) });
      last = now;
      setTimeout(tick, 10);
    };
    tick();
  });
  const seconds = async (action: () => Promise<unknown>) => {
    const start = Date.now();
    await action();
    return (Date.now() - start) / 1000;
  };
  await page.getByLabel('Elige un video o un audio').setInputFiles(process.env.LARGO!);
  const wave = await seconds(async () => {
    await expect(page.getByTestId('file-name')).toBeVisible({ timeout: 200_000 });
    await expect(page.getByText('Dibujando la onda')).toBeHidden({ timeout: 200_000 });
  });
  await page.getByLabel('Inicio', { exact: true }).fill('10');
  await page.getByLabel('Fin', { exact: true }).fill('59:50');
  await page.getByLabel('Formato').selectOption(format);
  const link = page.getByRole('link', { name: /Descargar/ });
  const encode = await seconds(async () => {
    await page.getByRole('button', { name: 'Exportar' }).click();
    await expect(link.or(page.getByRole('alert'))).toBeVisible({ timeout: 500_000 });
  });
  const longest = await page.evaluate(() => (window as unknown as { longest: number }).longest);
  const download = page.waitForEvent('download');
  await link.click();
  const path = info.outputPath(`largo.${format}`);
  await (await download).saveAs(path);
  const probe = ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path];
  const duration = Number(execFileSync('ffprobe', probe, { encoding: 'utf8' }));
  console.log(`${format}: onda ${wave} s, exportar ${encode} s, bloqueo máximo ${Math.round(longest)} ms, dura ${duration} s`);
  expect(Math.abs(duration - 3580)).toBeLessThan(0.1);
  expect(longest).toBeLessThan(200);
});
