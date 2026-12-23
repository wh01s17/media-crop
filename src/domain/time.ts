/** Segundos a `m:ss.mmm` o `h:mm:ss.mmm`. */
export function formatTime(seconds: number, decimals = 3): string {
  const scale = 10 ** decimals;
  const units = Math.round(Math.max(0, seconds) * scale);
  const whole = Math.floor(units / scale);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const rest = String(whole % 60).padStart(2, '0');
  const fraction = decimals ? `.${String(units % scale).padStart(decimals, '0')}` : '';
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}${fraction}` : `${minutes}:${rest}${fraction}`;
}

/** Acepta segundos (`75.5`) o tiempos (`1:15,5`, `1:02:03`). `null` si no se entiende. */
export function parseTime(text: string): number | null {
  const parts = text.trim().replace(',', '.').split(':');
  if (parts.length > 3 || !parts.every((part, i) => (i === parts.length - 1 ? /^\d+(\.\d*)?$/ : /^\d+$/).test(part)))
    return null;
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}
