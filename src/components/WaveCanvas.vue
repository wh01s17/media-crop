<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import type { View } from '../domain/view';
import type { Peaks } from '../stores/project';
import { drawWave, prepareCanvas } from './draw-wave';

/** Onda de un audio entre `from` y `to`; `view` son los segundos que ocupan todo el ancho. */
const props = defineProps<{ peaks?: Peaks; duration: number; view: View; from: number; to: number; gain: number }>();
const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const size = ref({ width: 0, height: 0 });
let pending = 0;

function draw() {
  const { width, height } = size.value;
  if (!canvas.value || !width) return;
  const context = prepareCanvas(canvas.value, width, height);
  context.fillStyle = getComputedStyle(canvas.value).color;
  const x = (seconds: number) => ((seconds - props.view.start) / (props.view.end - props.view.start)) * width;
  drawWave(context, { ...props, width, height }, Math.max(0, x(props.from)), Math.min(width, x(props.to)));
}

watch([() => ({ ...props }), () => props.peaks?.ready, size], () => {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(draw);
});
const observer = new ResizeObserver(([entry]) => (size.value = entry!.contentRect));
onMounted(() => observer.observe(canvas.value!));
onBeforeUnmount(() => {
  observer.disconnect();
  cancelAnimationFrame(pending);
});
</script>

<template>
  <canvas ref="canvas" class="pointer-events-none absolute inset-0 size-full" aria-hidden="true" />
</template>
