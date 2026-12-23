import { describe, expect, it } from 'vitest';
import { detectCueEncoding, findCueFile, mergeSheets, parseCue, planTracks } from '../../src/domain/cue';
import { albumFolder, safeName, trackFileNames } from '../../src/domain/filename';

const album = `REM GENRE "Rock"
REM DATE 1999
PERFORMER "Los Ejemplos"
TITLE "Disco: uno"
FILE "disco.wav" WAVE
  TRACK 01 AUDIO
    TITLE "Primera"
    INDEX 01 00:00:00
  TRACK 02 AUDIO
    TITLE "Segunda"
    PERFORMER "Invitada"
    INDEX 00 00:03:70
    INDEX 01 00:04:10
  TRACK 03 AUDIO
    INDEX 01 00:08:00
`;

describe('lectura del CUE', () => {
  it.each(['\n', '\r\n', '\r'])('lee álbum y pistas con cualquier salto de línea', (newline) => {
    const sheet = parseCue(album.replaceAll('\n', newline));
    expect(sheet).toMatchObject({ title: 'Disco: uno', performer: 'Los Ejemplos', genre: 'Rock', date: '1999' });
    expect(sheet.files[0]!.name).toBe('disco.wav');
    expect(sheet.files[0]!.tracks.map(({ start }) => start)).toEqual([0, 310, 600]);
    expect(sheet.files[0]!.tracks[1]).toMatchObject({ number: 2, title: 'Segunda', performer: 'Invitada' });
  });

  it('admite más de 99 minutos', () => {
    const sheet = parseCue('FILE a.wav WAVE\nTRACK 01 AUDIO\nINDEX 01 123:04:05');
    expect(sheet.files[0]).toMatchObject({ name: 'a.wav', tracks: [{ start: (123 * 60 + 4) * 75 + 5 }] });
  });

  it('asigna la pista al archivo de su INDEX 01', () => {
    const sheet = parseCue(`FILE "a.wav" WAVE
TRACK 01 AUDIO
INDEX 01 00:00:00
TRACK 02 AUDIO
INDEX 00 03:00:00
FILE "b.wav" WAVE
INDEX 01 00:00:00`);
    expect(sheet.files.map(({ tracks }) => tracks.map(({ number }) => number))).toEqual([[1], [2]]);
    expect(findCueFile(sheet, 'B.flac')).toBe(1);
    expect(findCueFile(sheet, 'otro.flac')).toBe(-1);
  });

  it('reúne las pistas de un FILE repetido y reparte nombres iguales', () => {
    const track = (number: number, time: string) => `TRACK 0${number} AUDIO\nINDEX 01 ${time}\n`;
    const repeated = parseCue(`FILE "a.wav" WAVE\n${track(1, '00:00:00')}FILE "a.wav" WAVE\n${track(2, '01:00:00')}`);
    expect(repeated.files.map(({ tracks }) => tracks.length)).toEqual([2]);

    const discs = parseCue(
      `FILE "CD1/01.wav" WAVE\n${track(1, '00:00:00')}FILE "CD2/01.wav" WAVE\n${track(2, '00:00:00')}`,
    );
    expect(discs.files).toHaveLength(2);
    expect(findCueFile(discs, '01.flac', (index) => index === 0)).toBe(1);
  });

  it('omite las pistas de datos', () => {
    const sheet = parseCue('FILE "a.bin" BINARY\nTRACK 01 MODE1/2352\nINDEX 01 00:00:00\nTRACK 02 AUDIO\nINDEX 01 10:00:00');
    expect(sheet.skipped).toEqual([1]);
    expect(sheet.files[0]!.tracks).toHaveLength(1);
  });

  it('explica los errores', () => {
    expect(() => parseCue('hola')).toThrow('No contiene ninguna pista');
    expect(() => parseCue('FILE "a" WAVE\nTRACK 01 AUDIO\nINDEX 01 00:61:00')).toThrow('Línea 3');
  });

  it('detecta la codificación', () => {
    expect(detectCueEncoding(new TextEncoder().encode('TITLE "Canción"'))).toBe('utf-8');
    expect(detectCueEncoding(new Uint8Array([0xef, 0xbb, 0xbf, 0x41]))).toBe('utf-8');
    expect(detectCueEncoding(new Uint8Array([0xff, 0xfe, 0x41, 0]))).toBe('utf-16le');
    expect(detectCueEncoding(new Uint8Array([0x43, 0xf3, 0x6e]))).toBe('windows-1252');
  });
});

describe('varios CUE de un álbum', () => {
  const part = (title: string, numbers: number[], disc = '') =>
    parseCue(
      `${disc}PERFORMER "Grupo"\nTITLE "${title}"\nFILE "imagen.wav" WAVE\n` +
        numbers.map((n, i) => `TRACK ${n} AUDIO\nINDEX 01 0${i}:00:00\n`).join(''),
    );
  const names = ['x pt.1.cue', 'x pt.2.cue'];
  const numbers = (sheet: ReturnType<typeof mergeSheets>) =>
    sheet.files.map(({ tracks }) => tracks.map(({ number }) => number));

  it('respeta la numeración si es continua y la completa si se repite', () => {
    expect(numbers(mergeSheets([part('A', [1, 2]), part('A', [3, 4])], names))).toEqual([[1, 2], [3, 4]]);
    expect(numbers(mergeSheets([part('A', [1, 2]), part('A', [1, 2])], names))).toEqual([[1, 2], [3, 4]]);
  });

  it('conserva la numeración por disco', () => {
    const discs = [1, 2].map((disc) => part('A', [1, 2], `REM DISCNUMBER ${disc}\n`));
    const sheet = mergeSheets(discs, names);
    expect(numbers(sheet)).toEqual([[1, 2], [1, 2]]);
    expect(sheet.files.map(({ disc }) => disc)).toEqual([1, 2]);
    expect(trackFileNames([{ number: 1, title: 'Uno', disc: 2 }], 'wv')).toEqual(['2-01 - Uno.wv']);
  });

  it.each([
    ['...And Justice (Disc 1)', '...And Justice (Disc 2)', '...And Justice'],
    ['Álbum pt.1', 'Álbum pt.2', 'Álbum'],
    ['Álbum', 'Álbum', 'Álbum'],
    ['Uno', 'Otro', 'Uno'],
  ])('une los títulos «%s» y «%s»', (a, b, expected) => {
    expect(mergeSheets([part(a, [1]), part(b, [1])], names).title).toBe(expected);
  });

  it('empareja por el nombre del CUE si FILE no ayuda', () => {
    const sheet = mergeSheets([part('A', [1]), part('A', [1])], names);
    expect(findCueFile(sheet, 'x pt.1.wv')).toBe(0);
    expect(findCueFile(sheet, 'X pt.2.wv')).toBe(1);
    expect(findCueFile(sheet, 'x pt.3.wv')).toBe(-1);
  });
});

describe('límites de las pistas', () => {
  const file = parseCue(album).files[0]!;

  it.each([44_100, 48_000, 96_000])('cubre todo el audio sin huecos a %i Hz', (rate) => {
    const tracks = planTracks(file, rate, rate * 12);
    expect(tracks[0]!.startSample).toBe(0);
    expect(tracks.at(-1)!.endSample).toBe(rate * 12);
    tracks.slice(1).forEach((track, i) => expect(track.startSample).toBe(tracks[i]!.endSample));
    expect(tracks[1]!.startSample).toBe((310 * rate) / 75);
  });

  const hidden = (time: string) =>
    planTracks(parseCue(`FILE "a" WAVE\nTRACK 01 AUDIO\nINDEX 01 ${time}`).files[0]!, 44_100, 441_000);

  it('ofrece el audio anterior a la primera pista', () => {
    expect(hidden('00:03:00').map(({ number, selected }) => [number, selected])).toEqual([[0, true], [1, true]]);
    expect(hidden('00:00:33')[0]).toMatchObject({ number: 0, selected: false, endSample: 33 * 588 });
  });

  it('rechaza un CUE de otro audio', () => {
    expect(() => planTracks(file, 44_100, 44_100 * 5)).toThrow('La pista 3 empieza después');
    expect(() => hidden('00:10:00')).toThrow('La pista 1 empieza después');
  });
});

describe('nombres de archivo', () => {
  it('limpia lo que no admite Windows', () => {
    expect(safeName('AC/DC: ¿Qué? "vivo"...')).toBe("AC-DC - ¿Qué 'vivo'");
    expect(safeName('con')).toBe('_con');
    expect(safeName('???')).toBe('');
    expect(safeName('../..')).toBe('..-');
  });

  it('numera, rellena y evita repetidos', () => {
    const tracks = [
      { number: 1, title: 'Uno' },
      { number: 1, title: 'uno' },
      { number: 2, title: '' },
    ];
    expect(trackFileNames(tracks, 'flac')).toEqual(['01 - Uno.flac', '01 - uno (2).flac', '02 - Pista 02.flac']);
  });

  it('nombra la carpeta del álbum', () => {
    expect(albumFolder('A', 'B', 'x')).toBe('A - B');
    expect(albumFolder('', '', 'disco')).toBe('disco');
  });
});
