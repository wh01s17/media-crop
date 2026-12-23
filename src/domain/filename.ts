const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
const MAX_LENGTH = 120;

/** Nombre válido en Windows, macOS y Linux. Vacío si no queda nada aprovechable. */
export function safeName(text: string): string {
  const clean = Array.from(
    text
      .normalize('NFC')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .replace(/\s*[/\\|]\s*/g, '-')
      .replace(/\s*:\s*/g, ' - ')
      .replace(/"/g, "'")
      .replace(/[*?<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  )
    .slice(0, MAX_LENGTH)
    .join('')
    .replace(/[. ]+$/, '');
  return RESERVED.test(clean.split('.')[0]!) ? `_${clean}` : clean;
}

export function trackFileNames(tracks: { number: number; title: string; disc?: number }[], extension: string): string[] {
  const used = new Set<string>();
  return tracks.map(({ number, title, disc }) => {
    const padded = String(number).padStart(2, '0');
    const prefix = disc ? `${disc}-${padded}` : padded;
    const base = `${prefix} - ${safeName(title) || `Pista ${padded}`}`;
    let name = base;
    for (let copy = 2; used.has(name.toLowerCase()); copy++) name = `${base} (${copy})`;
    used.add(name.toLowerCase());
    return `${name}.${extension}`;
  });
}

export const albumFolder = (performer: string, title: string, fallback: string) =>
  [performer, title].map(safeName).filter(Boolean).join(' - ') || safeName(fallback) || 'Pistas';
