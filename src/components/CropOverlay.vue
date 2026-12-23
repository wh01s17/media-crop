<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue';
import { centerCropAt, moveCrop, resizeCrop, type Handle } from '../domain/crop';
import type { CropRect } from '../domain/types';
import { useProject } from '../stores/project';

const project = useProject();
const area = useTemplateRef<HTMLElement>('area');
const announcement = ref('');

const CORNERS: [Handle, string, string][] = [
  ['nw', 'superior izquierda', 'cursor-nwse-resize'],
  ['ne', 'superior derecha', 'cursor-nesw-resize'],
  ['sw', 'inferior izquierda', 'cursor-nesw-resize'],
  ['se', 'inferior derecha', 'cursor-nwse-resize'],
];
const EDGES: [Handle, string, string][] = [
  ['n', 'superior', 'cursor-ns-resize'],
  ['e', 'derecho', 'cursor-ew-resize'],
  ['s', 'inferior', 'cursor-ns-resize'],
  ['w', 'izquierdo', 'cursor-ew-resize'],
];
const handles = computed(() => [
  ...CORNERS.map(([id, name, cursor]) => ({ id, label: `Esquina ${name}`, cursor })),
  // Con proporción fija un lado no puede moverse solo.
  ...(project.cropRatio ? [] : EDGES.map(([id, name, cursor]) => ({ id, label: `Lado ${name}`, cursor }))),
]);

const percent = (value: number) => `${value * 100}%`;
const frame = computed(() => {
  const { x, y, width, height } = project.crop;
  return { left: percent(x), top: percent(y), width: percent(width), height: percent(height) };
});
const position = (handle: Handle) => {
  const { x, y, width, height } = project.crop;
  const left = handle.includes('w') ? x : handle.includes('e') ? x + width : x + width / 2;
  const top = handle.includes('n') ? y : handle.includes('s') ? y + height : y + height / 2;
  return { left: percent(left), top: percent(top) };
};

let drag: { rect: CropRect; x: number; y: number } | undefined;

function grab(event: PointerEvent) {
  if (event.button !== 0) return;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  drag = { rect: project.crop, x: event.clientX, y: event.clientY };
}

function onMove(event: PointerEvent, handle?: Handle) {
  if (!drag || !area.value) return;
  const { width, height } = area.value.getBoundingClientRect();
  change(drag.rect, (event.clientX - drag.x) / width, (event.clientY - drag.y) / height, handle);
}

const drop = () => (drag = undefined);

function change(rect: CropRect, dx: number, dy: number, handle?: Handle) {
  project.crop = handle ? resizeCrop(rect, handle, dx, dy, project.cropRatio) : moveCrop(rect, dx, dy);
}

const ARROWS: Record<string, [number, number, string]> = {
  ArrowLeft: [-1, 0, 'a la izquierda'],
  ArrowRight: [1, 0, 'a la derecha'],
  ArrowUp: [0, -1, 'arriba'],
  ArrowDown: [0, 1, 'abajo'],
};

function onKey(event: KeyboardEvent, handle?: Handle) {
  const arrow = ARROWS[event.key];
  if (!arrow || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  const step = event.shiftKey ? 0.05 : 0.005;
  change(project.crop, arrow[0] * step, arrow[1] * step, handle);
  announcement.value = `${handle ? 'Tamaño del marco cambiado' : 'Marco movido'} ${arrow[2]}`;
}

/** Tocar fuera del marco lo lleva allí, sin tener que arrastrar. */
function onOutside(event: PointerEvent) {
  if (event.button !== 0 || !area.value) return;
  const { left, top, width, height } = area.value.getBoundingClientRect();
  project.crop = centerCropAt(project.crop, (event.clientX - left) / width, (event.clientY - top) / height);
}
</script>

<template>
  <div ref="area" class="absolute inset-0 touch-none select-none">
    <div class="absolute inset-0 overflow-hidden rounded-lg" @pointerdown="onOutside">
      <div class="pointer-events-none absolute shadow-[0_0_0_9999px_rgb(0_0_0/0.65)]" :style="frame" />
    </div>
    <button
      type="button"
      class="absolute cursor-grab touch-none border border-white/90 active:cursor-grabbing"
      :style="frame"
      aria-label="Marco de recorte. Muévelo con las flechas; con Mayús, más rápido"
      data-testid="crop"
      @pointerdown="grab"
      @pointermove="onMove($event)"
      @lostpointercapture="drop"
      @keydown="onKey"
    >
      <span class="pointer-events-none absolute inset-y-0 left-1/3 w-1/3 border-x border-white/30" />
      <span class="pointer-events-none absolute inset-x-0 top-1/3 h-1/3 border-y border-white/30" />
    </button>
    <button
      v-for="{ id, label, cursor } in handles"
      :key="id"
      type="button"
      class="absolute flex size-8 -translate-1/2 touch-none items-center justify-center rounded-full pointer-coarse:size-11"
      :class="cursor"
      :style="position(id)"
      :aria-label="`${label} del marco. Cambia el tamaño con las flechas`"
      @pointerdown="grab"
      @pointermove="onMove($event, id)"
      @lostpointercapture="drop"
      @keydown="onKey($event, id)"
    >
      <span class="size-3 rounded-full border border-black/40 bg-white shadow-sm" />
    </button>
    <p class="sr-only" aria-live="polite">{{ announcement }}</p>
  </div>
</template>
