/** Parte visible de la línea de tiempo, en segundos. */
export type View = { start: number; end: number };

export const MIN_VIEW_SECONDS = 0.5;

/** Acerca (`factor` < 1) o aleja manteniendo fijo el instante `anchor`. */
export function zoomView(view: View, factor: number, anchor: number, duration: number): View {
  const span = view.end - view.start;
  const next = Math.min(duration, Math.max(Math.min(MIN_VIEW_SECONDS, duration), span * factor));
  return panTo(anchor - ((anchor - view.start) / span) * next, next, duration);
}

export const panView = (view: View, seconds: number, duration: number): View =>
  panTo(view.start + seconds, view.end - view.start, duration);

function panTo(start: number, span: number, duration: number): View {
  const clamped = Math.max(0, Math.min(start, duration - span));
  return { start: clamped, end: clamped + span };
}
