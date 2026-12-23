import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';
import type { Trim } from '../domain/types';
import { useProject } from './project';

/** Reproducción del original; por defecto solo suena el tramo elegido. */
export const usePlayer = defineStore('player', () => {
  const project = useProject();
  const element = shallowRef<HTMLMediaElement>();
  const time = ref(0);
  const playing = ref(false);
  let frame = 0;
  /** Fin de la parte que se escucha; sin valor, el del corte. */
  let rangeEnd: number | undefined;
  /** Se reproduce el archivo entero, sin detenerse en el corte. */
  let playsAll = false;

  function tick() {
    const media = element.value;
    if (!media) return;
    time.value = media.currentTime;
    const stop = Math.min(rangeEnd ?? project.end, project.end);
    if (!playsAll && media.currentTime >= stop) {
      media.pause();
      seek(stop);
    } else frame = requestAnimationFrame(tick);
  }

  function attach(media: HTMLMediaElement | undefined) {
    cancelAnimationFrame(frame);
    element.value = media;
    time.value = 0;
    playing.value = false;
  }

  function onPlay() {
    playing.value = true;
    frame = requestAnimationFrame(tick);
  }

  function onPause() {
    playing.value = false;
    cancelAnimationFrame(frame);
  }

  function seek(seconds: number) {
    rangeEnd = undefined;
    const target = Math.min(Math.max(0, seconds), project.info?.duration ?? 0);
    time.value = target;
    if (element.value) element.value.currentTime = target;
  }

  function toggle() {
    const media = element.value;
    if (!media) return;
    if (!media.paused) return media.pause();
    playsAll = false;
    if (time.value < project.start || time.value >= project.end - 0.01) seek(project.start);
    media.play().catch(() => {});
  }

  /** Reproduce desde el cabezal hasta el final del archivo. */
  function toggleAll() {
    const media = element.value;
    if (!media) return;
    if (!media.paused) return media.pause();
    if (media.ended || time.value >= media.duration - 0.05) seek(0);
    playsAll = true;
    media.play().catch(() => {});
  }

  /** Escucha solo un trozo y se detiene al final. */
  function playRange({ start, end }: Trim) {
    seek(start);
    rangeEnd = end;
    playsAll = false;
    element.value?.play().catch(() => {});
  }

  return { element, time, playing, attach, onPlay, onPause, seek, toggle, toggleAll, playRange };
});
