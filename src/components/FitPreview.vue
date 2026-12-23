<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import type { Size } from '../domain/types';
import { BlurredFit } from '../media/blurred-fit';

/** El video completo sobre fondo difuminado, tal como se exportará. Tapa al `<video>` que lo alimenta. */
const props = defineProps<{ video: HTMLVideoElement; image: Size }>();
const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
let fit: BlurredFit | undefined;
let frame = 0;
/** Al saltar, el aviso de fotograma puede llegar antes de que se pueda dibujar. */
const READY_EVENTS = ['loadeddata', 'seeked', 'canplay'];

function draw() {
  const context = canvas.value?.getContext('2d', { alpha: false });
  if (!context || !fit || props.video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
  fit.draw(context, props.image, (target, ...box) => target.drawImage(props.video, ...box));
}

/** Se llama con cada fotograma nuevo, también al saltar con el video en pausa. */
function onFrame() {
  draw();
  frame = props.video.requestVideoFrameCallback(onFrame);
}

const observer = new ResizeObserver(([entry]) => {
  const { width, height } = entry!.contentRect;
  if (!canvas.value || !width || !height) return;
  const size = {
    width: Math.round(width * window.devicePixelRatio),
    height: Math.round(height * window.devicePixelRatio),
  };
  Object.assign(canvas.value, size);
  fit = new BlurredFit(size);
  draw();
});

onMounted(() => {
  observer.observe(canvas.value!);
  for (const name of READY_EVENTS) props.video.addEventListener(name, draw);
  onFrame();
});
watch(() => props.image, draw);
onBeforeUnmount(() => {
  observer.disconnect();
  for (const name of READY_EVENTS) props.video.removeEventListener(name, draw);
  props.video.cancelVideoFrameCallback(frame);
});
</script>

<template>
  <canvas
    ref="canvas"
    role="img"
    aria-label="Video completo sobre fondo difuminado"
    data-testid="fit"
    class="absolute inset-0 size-full rounded-lg"
  />
</template>
