import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { media, openFile, pcmHash, probe, useDownloads } from './helpers';

async function convert(page: Page, info: TestInfo, file: string, start: number, end: number, format: string) {
  await useDownloads(page);
  await openFile(page, file);
  await page.getByLabel('Inicio', { exact: true }).fill(String(start));
  await page.getByLabel('Fin', { exact: true }).fill(String(end));
  await page.getByLabel('Formato').selectOption(format);
  await page.getByRole('button', { name: 'Exportar' }).click();
  const link = page.getByRole('link', { name: /Descargar/ });
  await expect(link.or(page.getByRole('alert'))).toBeVisible({ timeout: 60_000 });
  expect(await page.getByRole('alert').allTextContents()).toEqual([]);
  const download = page.waitForEvent('download');
  await link.click();
  const path = info.outputPath(`salida.${format}`);
  await (await download).saveAs(path);
  return path;
}

for (const depth of [16, 24]) {
  for (const from of ['wv', 'flac', 'wav']) {
    for (const to of ['wv', 'flac', 'wav']) {
      test(`${from} a ${to} conserva las muestras a ${depth} bits`, async ({ page }, info) => {
        const path = await convert(page, info, `s${depth}.${from}`, 1.2345, 7.5, to);
        const frames: [number, number] = [Math.round(1.2345 * 44_100), 7.5 * 44_100];
        expect(pcmHash(path)).toBe(pcmHash(media(`s${depth}.wav`), frames));
        const { streams, format } = probe(path);
        expect(Number(streams[0]!.bits_per_raw_sample || streams[0]!.bits_per_sample)).toBe(depth);
        expect(Number(format.duration)).toBeCloseTo(6.2655, 3);
      });
    }
  }
}

for (const format of ['mp3', 'm4a']) {
  test(`exporta a ${format}`, async ({ page }, info) => {
    const { streams, format: container } = probe(await convert(page, info, 's16.flac', 1, 6, format));
    expect(streams[0]!.codec_name).toBe(format === 'mp3' ? 'mp3' : 'aac');
    expect(Math.abs(Number(container.duration) - 5)).toBeLessThan(0.1);
  });
}

for (const file of ['horizontal.mp4', 'rotado.mp4', 'video.mkv', 'sin-audio.mp4']) {
  test(`${file} a MP4 vertical`, async ({ page }, info) => {
    const { streams, format } = probe(await convert(page, info, file, 1, 4, 'mp4'));
    const codecs = streams.map((stream) => stream.codec_name);
    expect(codecs).toEqual(file === 'sin-audio.mp4' ? ['h264'] : ['h264', 'aac']);
    expect([streams[0]!.width, streams[0]!.height]).toEqual([1080, 1920]);
    expect(Math.abs(Number(format.duration) - 3)).toBeLessThan(0.1);
  });
}

test('no envía ningún dato por la red', async ({ page }, info) => {
  const sent: string[] = [];
  page.on('request', (request) => {
    const { protocol, hostname } = new URL(request.url());
    if (request.postDataBuffer() || (protocol.startsWith('http') && hostname !== 'localhost')) sent.push(request.url());
  });
  await convert(page, info, 'horizontal.mp4', 0, 1, 'mp4');
  expect(sent).toEqual([]);
});
