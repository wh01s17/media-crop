import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';
import { useProject } from './project';

/** Reproducción del original; por defecto solo suena el tramo elegido. */
export const usePlayer = defineStore('player', () => {
  const project = useProject();
  const element = shallowRef<HTMLMediaElement>();
  const time = ref(0);
  const playing = ref(false);
  let frame = 0;

  function tick() {
    const media = element.value;
    if (!media) return;
    time.value = media.currentTime;
    if (media.currentTime >= project.end) {
      media.pause();
      seek(project.end);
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
    const target = Math.min(Math.max(0, seconds), project.info?.duration ?? 0);
    time.value = target;
    if (element.value) element.value.currentTime = target;
  }

  function toggle() {
    const media = element.value;
    if (!media) return;
    if (!media.paused) return media.pause();
    if (time.value < project.start || time.value >= project.end - 0.01) seek(project.start);
    media.play().catch(() => {});
  }

  return { element, time, playing, attach, onPlay, onPause, seek, toggle };
});
