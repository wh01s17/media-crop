import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { media, pcmHash, probe } from './helpers';

// Los inicios no caen en un límite de bloque de ningún códec.
const sheet = (audio: string, title = 'Canción') => `REM GENRE Rock
REM DATE 1999
PERFORMER "Los Ejemplos"
TITLE "Disco: uno"
FILE "${audio}" WAVE
  TRACK 01 AUDIO
    TITLE "${title}"
    INDEX 01 00:00:00
  TRACK 02 AUDIO
    TITLE "AC/DC?"
    PERFORMER "Invitada"
    INDEX 00 00:03:70
    INDEX 01 00:04:13
  TRACK 03 AUDIO
    INDEX 01 00:08:01
`;

const cueFile = (text: string | Buffer) => ({ name: 'disco.cue', mimeType: 'text/plain', buffer: Buffer.from(text) });

const withoutPickers = (page: Page) =>
  page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showSaveFilePicker');
    Reflect.deleteProperty(window, 'showDirectoryPicker');
  });

async function openAudio(page: Page, name: string) {
  await page.goto('/');
  await page.getByLabel('Elige un video o un audio').setInputFiles(media(name));
  await expect(page.getByTestId('file-name')).toHaveText(name);
}

for (const [file, format] of [
  ['s16.flac', 'flac'],
  ['s24.wv', 'wv'],
  ['s24.flac', 'wav'],
] as const) {
  test(`divide ${file} en ${format} sin perder ni repetir muestras`, async ({ page }, info) => {
    await withoutPickers(page);
    await openAudio(page, file);
    await page.getByLabel('Añadir CUE').setInputFiles(cueFile(sheet(file.replace(/\w+$/, 'wav'))));
    await page.getByLabel('Formato').selectOption(format);
    await page.getByRole('button', { name: 'Exportar 3 pistas' }).click();
    const link = page.getByRole('link', { name: 'Descargar Los Ejemplos - Disco - uno.zip' });
    await expect(link).toBeVisible({ timeout: 30_000 });
    const download = page.waitForEvent('download');
    await link.click();
    const zip = info.outputPath('album.zip');
    await (await download).saveAs(zip);

    const folder = info.outputPath('album');
    mkdirSync(folder);
    execFileSync('bsdtar', ['-xf', zip, '-C', folder]);
    const album = join(folder, 'Los Ejemplos - Disco - uno');
    const names = readdirSync(album).sort();
    expect(names).toEqual([`01 - Canción.${format}`, `02 - AC-DC.${format}`, `03 - Pista 03.${format}`]);

    const list = info.outputPath('lista.txt');
    writeFileSync(list, names.map((name) => `file '${join(album, name)}'\n`).join(''));
    const joined = info.outputPath('unido.wav');
    const inputs = names.flatMap((name) => ['-i', join(album, name)]);
    const filter = `${names.map((_, i) => `[${i}:a]`).join('')}concat=n=${names.length}:v=0:a=1`;
    execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...inputs, '-filter_complex', filter, '-c:a', 'pcm_s32le', joined]);
    expect(pcmHash(joined)).toBe(pcmHash(media(file)));

    const { format: container } = probe(join(album, names[1]!));
    const tags = Object.fromEntries(Object.entries(container.tags ?? {}).map(([key, value]) => [key.toLowerCase(), value]));
    expect(tags).toMatchObject({ title: 'AC/DC?', artist: 'Invitada', album: 'Disco: uno' });
    expect(tags.track).toMatch(/^2/);
    expect(tags.date ?? tags.year).toMatch(/^1999/);
  });
}

test('pide el audio si solo se abre el CUE y corrige la codificación', async ({ page }) => {
  await page.goto('/');
  const input = page.getByLabel('Elige un video o un audio');
  // «Песня» en Windows-1251.
  const [before, after] = sheet('s16.wav', '#').split('#') as [string, string];
  await input.setInputFiles(
    cueFile(Buffer.concat([Buffer.from(before), Buffer.from([0xcf, 0xe5, 0xf1, 0xed, 0xff]), Buffer.from(after)])),
  );
  await expect(page.getByText('Busca «s16.wav»')).toBeVisible();
  await input.setInputFiles(media('s16.flac'));
  const title = page.getByLabel('Título de la pista 1');
  await expect(title).toHaveValue('Ïåñíÿ');
  await page.getByLabel('Texto del CUE').selectOption('windows-1251');
  await expect(title).toHaveValue('Песня');
});

test('escucha una pista y ajusta el corte a ella', async ({ page }) => {
  await openAudio(page, 's16.flac');
  await page.getByLabel('Añadir CUE').setInputFiles(cueFile(sheet('s16.wav')));
  await page.getByRole('button', { name: 'Escuchar la pista 2' }).click();
  await expect(page.getByLabel('Inicio', { exact: true })).toHaveValue('0:04.173');
  await expect(page.getByLabel('Fin', { exact: true })).toHaveValue('0:08.013');
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
});

test('avisa si el CUE no corresponde al audio', async ({ page }) => {
  await openAudio(page, 's16.flac');
  await page.getByLabel('Añadir CUE').setInputFiles(cueFile(sheet('otro.wav')));
  await expect(page.getByText('El CUE nombra otro archivo (otro.wav)')).toBeVisible();
  await page.getByRole('button', { name: 'Quitar CUE' }).click();
  await page.getByLabel('Añadir CUE').setInputFiles(cueFile(sheet('s16.wav').replace('00:08:01', '00:20:00')));
  await expect(page.getByRole('alert')).toContainText('La pista 3 empieza después de que acabe el audio');
});

test('escribe en la carpeta elegida y pregunta antes de reemplazar', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { showDirectoryPicker: () => navigator.storage.getDirectory() });
  });
  const list = () =>
    page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const names: string[] = [];
      for await (const name of (await root.getDirectoryHandle('Los Ejemplos - Disco - uno')).keys()) names.push(name);
      return names.sort();
    });
  await openAudio(page, 's16.flac');
  await page.getByLabel('Añadir CUE').setInputFiles(cueFile(sheet('s16.wav')));
  await page.getByLabel('Exportar la pista 1').uncheck();
  const button = page.getByRole('button', { name: 'Exportar 2 pistas' });
  await button.click();
  await expect(page.getByRole('status')).toContainText('2 pistas en la carpeta Los Ejemplos - Disco - uno');
  expect(await list()).toEqual(['02 - AC-DC.flac', '03 - Pista 03.flac']);

  await button.click();
  const dialog = page.getByRole('dialog', { name: '¿Reemplazar archivos?' });
  await expect(dialog.getByRole('listitem')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toBeHidden();
  await expect(button).toBeEnabled();
});

test('en móvil la página no se desborda a lo ancho', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAudio(page, 's16.flac');
  await page.getByLabel('Añadir CUE').setInputFiles(cueFile(sheet('s16.wav')));
  await expect(page.getByLabel('Título de la pista 1')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
