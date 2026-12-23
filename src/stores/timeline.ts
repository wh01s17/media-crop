import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { panView, zoomView, type View } from '../domain/view';
import { usePlayer } from './player';
import { useProject } from './project';

/** Parte visible de la línea de tiempo, común a la onda principal y a los audios añadidos. */
export const useTimeline = defineStore('timeline', () => {
  const project = useProject();
  const player = usePlayer();
  const duration = computed(() => project.info?.duration ?? 0);
  const view = ref<View>({ start: 0, end: duration.value });
  const span = computed(() => view.value.end - view.value.start);
  const zoomed = computed(() => span.value < duration.value - 1e-6);

  const showAll = () => (view.value = { start: 0, end: duration.value });
  watch(() => project.previewUrl, showAll, { flush: 'sync' });

  const percent = (seconds: number) => ((seconds - view.value.start) / span.value) * 100;
  const visible = (seconds: number) => seconds >= view.value.start - 1e-9 && seconds <= view.value.end + 1e-9;
  /** Segundo que corresponde a un punto de la pantalla, aunque quede fuera de la tira. */
  const timeAt = (clientX: number, strip: HTMLElement) => {
    const box = strip.getBoundingClientRect();
    return view.value.start + ((clientX - box.left) / box.width) * span.value;
  };

  const pan = (seconds: number) => (view.value = panView(view.value, seconds, duration.value));
  const zoom = (factor: number, anchor = player.time) => {
    const center = visible(anchor) ? anchor : (view.value.start + view.value.end) / 2;
    view.value = zoomView(view.value, factor, center, duration.value);
  };

  function onWheel(event: WheelEvent) {
    const strip = event.currentTarget as HTMLElement;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      zoom(Math.exp(event.deltaY * 0.005), timeAt(event.clientX, strip));
    } else if (zoomed.value && (event.deltaX || event.shiftKey)) {
      event.preventDefault();
      pan(((event.deltaX || event.deltaY) / strip.clientWidth) * span.value);
    }
  }

  // Al reproducir con zoom, la vista sigue al cabezal.
  watch(
    () => player.time,
    (time) => {
      if (player.playing && !visible(time)) pan(time - view.value.start);
    },
  );

  return { duration, view, span, zoomed, showAll, percent, visible, timeAt, pan, zoom, onWheel };
});
