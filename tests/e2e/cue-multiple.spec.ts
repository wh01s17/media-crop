import { execFileSync } from 'node:child_process';
import { basename } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { exportAlbum, joinedHash, media, pcmHash, probe, withoutPickers } from './helpers';

const track = (number: number, title: string, time: string) =>
  `TRACK 0${number} AUDIO\nTITLE "${title}"\nINDEX 01 ${time}\n`;

const sides = (a = 'cara-a.wav', b = 'cara-b.wav') => ({
  name: 'disco.cue',
  mimeType: 'text/plain',
  buffer: Buffer.from(
    `PERFORMER "Grupo"\nTITLE "Doble"\nFILE "${a}" WAVE\n${track(1, 'Uno', '00:00:00')}${track(2, 'Dos', '00:02:13')}` +
      `FILE "${b}" WAVE\n${track(3, 'Tres', '00:00:00')}${track(4, 'Cuatro', '00:03:07')}`,
  ),
});

const read = (name: string) => ({
  name,
  mimeType: '',
  buffer: execFileSync('cat', [media(name)], { maxBuffer: 1 << 28 }),
});

const choose = (page: Page) => page.getByLabel('Elige un video o un audio');
const title = (page: Page, number: number) => page.getByLabel(`Título de la pista ${number}`);

const temporaryFiles = (page: Page) =>
  page.evaluate(async () => {
    const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('temp');
    let count = 0;
    for await (const _ of folder.keys()) count++;
    return count;
  });

test.beforeEach(async ({ page }) => {
  await withoutPickers(page);
  await page.goto('/');
});

test('abre a la vez el CUE y sus dos audios y no pierde muestras', async ({ page }, info) => {
  // Desordenados: se abre primero el que va antes en el CUE.
  await choose(page).setInputFiles([read('cara-b.wv'), sides(), read('cara-a.flac')]);
  await expect(title(page, 4)).toHaveValue('Cuatro');
  await expect(page.getByTestId('file-name')).toHaveText('cara-a.flac');
  await expect(page.getByLabel('Audios que faltan')).toBeHidden();

  await page.getByLabel('Formato').selectOption('flac');
  const paths = await exportAlbum(page, info, 4, 'Grupo - Doble');
  expect(paths.map((path) => basename(path))).toEqual(['01 - Uno.flac', '02 - Dos.flac', '03 - Tres.flac', '04 - Cuatro.flac']);
  expect(joinedHash(paths, info)).toBe(pcmHash(media('s16.wav')));
  expect(probe(paths[3]!).format.tags).toMatchObject({ track: expect.stringMatching(/^4/) });

  // Las pistas temporales se borran al momento y el audio convertido, al quitar el CUE.
  expect(await temporaryFiles(page)).toBe(2);
  await page.getByRole('button', { name: 'Quitar CUE' }).click();
  await expect.poll(() => temporaryFiles(page)).toBe(1);
});

test('pide todos los audios si solo se abre el CUE', async ({ page }) => {
  await choose(page).setInputFiles(sides());
  await expect(page.getByText('Ahora elige los 2 audios')).toBeVisible();
  await choose(page).setInputFiles([media('cara-a.flac'), media('cara-b.wv')]);
  await expect(title(page, 4)).toBeVisible();
});

test('añade después el audio que falta, por nombre o a mano', async ({ page }) => {
  await choose(page).setInputFiles([sides('cara-a.wav', 'otro nombre.wav'), read('cara-a.flac')]);
  await expect(title(page, 2)).toBeVisible();
  await expect(title(page, 3)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Exportar 2 pistas' })).toBeEnabled();
  await title(page, 2).fill('Editada');

  const missing = page.getByLabel('Audios que faltan');
  await expect(missing).toContainText('Falta 1 de los 2 audios');
  await missing.getByLabel('Añadir audios').setInputFiles(media('cara-b.wv'));
  await expect(page.getByRole('alert')).toContainText('El CUE no nombra cara-b.wv');
  await missing.getByLabel('Elegir el audio de otro nombre.wav').setInputFiles(media('cara-b.wv'));
  await expect(title(page, 3)).toBeVisible();
  await expect(title(page, 2)).toHaveValue('Editada');
  await expect(missing).toBeHidden();
  await expect(page.getByRole('alert')).toBeHidden();
});

test('usa los audios elegidos antes que el CUE', async ({ page }) => {
  await choose(page).setInputFiles([media('cara-a.flac'), media('cara-b.wv')]);
  await expect(page.getByText('Añade el CUE del álbum para usar también el otro')).toBeVisible();
  await page.getByLabel('Añadir CUE').setInputFiles(sides());
  await expect(title(page, 4)).toBeVisible();
});

test('escucha una pista de otro audio sin perder los cambios', async ({ page }) => {
  await choose(page).setInputFiles([sides(), read('cara-a.flac'), read('cara-b.wv')]);
  await title(page, 1).fill('Editada');
  await page.getByLabel('Formato').selectOption('wav');
  await page.getByRole('button', { name: 'Escuchar la pista 4' }).click();
  await expect(page.getByTestId('file-name')).toHaveText('cara-b.wv');
  await expect(page.getByLabel('Inicio', { exact: true })).toHaveValue('0:03.093');
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
  await expect(title(page, 1)).toHaveValue('Editada');
  await expect(page.getByLabel('Formato')).toHaveValue('wav');
  await expect(page.getByRole('button', { name: 'Exportar 4 pistas' })).toBeEnabled();
});

test('un audio que no encaja no descarta el resto', async ({ page }) => {
  await choose(page).setInputFiles([sides('cara-a.wav', 'audio.wav'), read('cara-a.flac')]);
  await expect(title(page, 2)).toBeVisible();
  const cut = { ...read('fuerte.dsf'), name: 'audio.dsf' };
  await page.getByLabel('Añadir audios').setInputFiles(cut);
  await expect(page.getByRole('alert')).toContainText('audio.dsf: La pista 4 empieza después de que acabe el audio');
  await expect(title(page, 2)).toBeVisible();
});

test('varios DSD comparten frecuencia y ajuste de volumen', async ({ page }, info) => {
  const cue = {
    ...sides(),
    buffer: Buffer.from(
      `TITLE "Dos"\nFILE "tono.wav" WAVE\n${track(1, 'Tono', '00:00:00')}FILE "fuerte.wav" WAVE\n${track(2, 'Fuerte', '00:00:00')}`,
    ),
  };
  await choose(page).setInputFiles([cue, read('tono.dsf'), read('fuerte.dsf')]);
  await expect(title(page, 2)).toBeVisible();
  await expect(page.getByText('se bajan todas las pistas por igual')).toBeVisible();
  await page.getByLabel('Frecuencia de conversión').selectOption('44100');
  await expect(page.getByLabel('Frecuencia de conversión')).toHaveValue('44100', { timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Exportar 2 pistas' })).toBeEnabled();
  const paths = await exportAlbum(page, info, 2, 'Dos');
  expect(paths.map((path) => probe(path).streams[0]!.sample_rate)).toEqual(['44100', '44100']);

  const peak = (path: string) => {
    const raw = execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', path, '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
    const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
    return samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  };
  // El tono de 0,5 baja en la misma proporción que la pista que se pasaba del máximo.
  expect(peak(paths[1]!)).toBeGreaterThan(0.99);
  expect(peak(paths[0]!)).toBeGreaterThan(0.35);
  expect(peak(paths[0]!)).toBeLessThan(0.48);
});

/** Un CUE por cara, ambos numerados desde 1, como en muchas copias de vinilos. */
const side = (part: number, first: string, second: string, time: string, file = `Disco [2LP] pt.${part}.wv`) => ({
  name: `Disco [2LP] pt.${part}.cue`,
  mimeType: 'application/x-cue',
  buffer: Buffer.from(`PERFORMER "Grupo"\nTITLE "Doble"\nFILE "${file}" WAVE\n${track(1, first, '00:00:00')}${track(2, second, time)}`),
});
const renamed = (source: string, name: string) => ({ ...read(source), name });

test('une dos CUE con sus dos audios e ignora la carátula y los textos', async ({ page }, info) => {
  await choose(page).setInputFiles([
    { name: 'front.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('no es audio') },
    side(2, 'Tres', 'Cuatro', '00:03:07'),
    renamed('cara-b.wv', 'Disco [2LP] pt.2.wv'),
    side(1, 'Uno', 'Dos', '00:02:13'),
    renamed('cara-a.flac', 'Disco [2LP] pt.1.flac'),
    { name: 'track list.TXT', mimeType: 'text/plain', buffer: Buffer.from('lista') },
  ]);
  await expect(title(page, 4)).toHaveValue('Cuatro');
  await expect(page.getByTestId('file-name')).toHaveText('Disco [2LP] pt.1.flac');
  await expect(page.getByRole('alert')).toBeHidden();
  const paths = await exportAlbum(page, info, 4, 'Grupo - Doble');
  expect(paths.map((path) => basename(path))).toEqual(['01 - Uno.flac', '02 - Dos.flac', '03 - Tres.flac', '04 - Cuatro.flac']);
  expect(joinedHash(paths, info)).toBe(pcmHash(media('s16.wav')));
});

test('acepta los CUE de uno en uno y luego los audios', async ({ page }) => {
  await choose(page).setInputFiles(side(2, 'Tres', 'Cuatro', '00:03:07', 'imagen.wav'));
  await expect(page.getByText('Busca «imagen.wav»')).toBeVisible();
  await choose(page).setInputFiles(side(1, 'Uno', 'Dos', '00:02:13', 'imagen.wav'));
  await expect(page.getByText('Ahora elige los 2 audios de estos 2 CUE')).toBeVisible();
  // Los dos FILE dicen lo mismo: decide el nombre de cada CUE.
  await choose(page).setInputFiles([
    renamed('cara-b.wv', 'Disco [2LP] pt.2.wv'),
    renamed('cara-a.flac', 'Disco [2LP] pt.1.flac'),
  ]);
  await expect(title(page, 4)).toHaveValue('Cuatro');
  await page.getByRole('button', { name: 'Escuchar la pista 4' }).click();
  await expect(page.getByTestId('file-name')).toHaveText('Disco [2LP] pt.2.wv');
});

test('acepta todo arrastrado a la vez', async ({ page }) => {
  const files = [side(1, 'Uno', 'Dos', '00:02:13'), renamed('cara-a.flac', 'Disco [2LP] pt.1.flac')].map(
    ({ name, buffer }) => ({ name, base64: buffer.toString('base64') }),
  );
  const transfer = await page.evaluateHandle((list) => {
    const data = new DataTransfer();
    for (const { name, base64 } of list)
      data.items.add(new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], name));
    return data;
  }, files);
  await page.getByText('Suelta aquí un video o un audio').dispatchEvent('drop', { dataTransfer: transfer });
  await expect(title(page, 2)).toHaveValue('Dos');
});

test('cambiar entre partes no las vuelve a convertir', async ({ page }) => {
  // Cada conversión de WV crea un temporal con otro nombre.
  const names = () =>
    page.evaluate(async () => {
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('temp');
      const list: string[] = [];
      for await (const name of folder.keys()) list.push(name);
      return list.sort();
    });
  await choose(page).setInputFiles([
    side(1, 'Uno', 'Dos', '00:02:13'),
    renamed('s16.wv', 'Disco [2LP] pt.1.wv'),
    side(2, 'Tres', 'Cuatro', '00:03:07'),
    renamed('cara-b.wv', 'Disco [2LP] pt.2.wv'),
  ]);
  await expect(title(page, 4)).toBeVisible();
  // La segunda parte se prepara sola, sin que nadie la pida.
  await expect.poll(async () => (await names()).length).toBe(2);
  const converted = await names();

  const list = page.getByRole('region', { name: 'Pistas del CUE' });
  await list.evaluate((element) => element.setAttribute('data-original', ''));
  for (const [track, part] of [[4, 2], [1, 1], [3, 2], [2, 1]]) {
    await page.getByRole('button', { name: `Escuchar la pista ${track}` }).click();
    await expect(page.getByTestId('file-name')).toHaveText(`Disco [2LP] pt.${part}.wv`);
    await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
  }
  expect(await names()).toEqual(converted);
  // El editor no se ha vuelto a crear, así que la página no salta.
  await expect(list).toHaveAttribute('data-original', '');
});
