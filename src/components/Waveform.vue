<script setup lang="ts">
import { ChevronLeft, ChevronRight, Maximize2, Pause, Play, Scissors, ZoomIn, ZoomOut } from '@lucide/vue';
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { formatTime } from '../domain/time';
import { MIN_VIEW_SECONDS } from '../domain/view';
import { useCue } from '../stores/cue';
import { useParts } from '../stores/parts';
import { usePlayer } from '../stores/player';
import { useProject } from '../stores/project';
import { useTimeline } from '../stores/timeline';
import { drawWave, prepareCanvas } from './draw-wave';

const MIN_SELECTION = 0.01;

const project = useProject();
const player = usePlayer();
const cue = useCue();
const timeline = useTimeline();
const parts = useParts();
/** Límites entre pistas o entre partes del video, en segundos. */
const divisions = computed(() => {
  if (parts.active) return parts.cuts.map((time, index) => ({ number: index + 2, time }));
  return cue.tracks
    .filter(({ fileIndex }) => fileIndex === cue.currentIndex)
    .slice(1)
    .map(({ number, startSample }) => ({ number, time: startSample / project.info!.audio!.sampleRate }));
});
const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const strip = useTemplateRef<HTMLElement>('strip');
const width = ref(0);
const { duration, view, span, zoomed } = storeToRefs(timeline);
const { percent, visible, pan, zoom } = timeline;
/** Sin sonido no hay onda que mostrar: basta una tira para elegir el corte. */
const height = computed(() => (project.info?.audio ? 180 : 72));
const timeAt = (clientX: number) => Math.min(view.value.end, Math.max(view.value.start, timeline.timeAt(clientX, strip.value!)));

const handles = computed(() => [
  { side: 'start' as const, label: 'Tirador de inicio', value: project.start, min: 0, max: project.end },
  { side: 'end' as const, label: 'Tirador de fin', value: project.end, min: project.start, max: duration.value },
]);

function move(side: 'start' | 'end', seconds: number) {
  if (side === 'start') project.setStart(Math.min(seconds, project.end - MIN_SELECTION));
  else project.setEnd(Math.max(seconds, project.start + MIN_SELECTION));
}

function onHandleKey(event: KeyboardEvent, side: 'start' | 'end') {
  const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
  const value = project[side];
  if (direction) move(side, value + direction * (event.shiftKey ? 1 : 0.01));
  else if (event.key === 'Home') move(side, 0);
  else if (event.key === 'End') move(side, duration.value);
  else return;
  event.preventDefault();
  event.stopPropagation();
}

/** Un número es el índice de un corte entre partes. */
type Target = 'start' | 'end' | 'seek' | number;
let dragging: Target | undefined;

function onPointerDown(event: PointerEvent, target: Target) {
  if (event.button !== 0) return;
  dragging = target;
  strip.value!.setPointerCapture(event.pointerId);
  onPointerMove(event);
}

function onPointerMove(event: PointerEvent) {
  if (dragging === undefined) return;
  if (typeof dragging === 'number') parts.move(dragging, timeAt(event.clientX));
  else if (dragging === 'seek') player.seek(timeAt(event.clientX));
  else move(dragging, timeAt(event.clientX));
}

const tools = computed(() => [
  { label: 'Atrás', icon: ChevronLeft, disabled: view.value.start <= 0, run: () => pan(-span.value / 2) },
  { label: 'Adelante', icon: ChevronRight, disabled: view.value.end >= duration.value, run: () => pan(span.value / 2) },
  { label: 'Alejar', icon: ZoomOut, disabled: !zoomed.value, run: () => zoom(2) },
  { label: 'Acercar', icon: ZoomIn, disabled: span.value <= MIN_VIEW_SECONDS, run: () => zoom(0.5) },
  {
    label: 'Ver todo',
    icon: Maximize2,
    disabled: !zoomed.value,
    run: timeline.showAll,
  },
]);

function draw() {
  const element = canvas.value;
  if (!element || !width.value) return;
  const context = prepareCanvas(element, width.value, height.value);

  const styles = getComputedStyle(element);
  const color = (name: string) => styles.getPropertyValue(`--color-${name}`);
  const x = (seconds: number) => (percent(seconds) / 100) * width.value;
  const from = Math.max(0, Math.min(width.value, x(project.start)));
  const to = Math.max(from, Math.min(width.value, x(project.end)));

  piece(0, from, 'transparent', color('muted-foreground'), 0.4);
  piece(from, to, color('secondary'), color('foreground'), 1);
  piece(to, width.value, 'transparent', color('muted-foreground'), 0.4);

  function piece(left: number, right: number, background: string, color: string, opacity: number) {
    if (right <= left) return;
    context.globalAlpha = opacity;
    context.fillStyle = background;
    context.fillRect(left, 0, right - left, height.value);
    context.fillStyle = color;
    const wave = { peaks: project.peaks, duration: duration.value, view: view.value, width: width.value, height: height.value };
    drawWave(context, wave, left, right);
    context.globalAlpha = 1;
  }
}

function onCutKey(event: KeyboardEvent, index: number) {
  const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
  if (direction) parts.move(index, parts.cuts[index]! + direction * (event.shiftKey ? 1 : 0.01));
  else if (event.key === 'Delete' || event.key === 'Backspace') parts.remove(index);
  else return;
  event.preventDefault();
  event.stopPropagation();
}

let pending = 0;
const scheduleDraw = () => {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(draw);
};
watch([() => project.start, () => project.end, () => project.peaks, view, width, height], scheduleDraw);
// `triggerRef` avisa de los picos nuevos aunque el objeto sea el mismo.
watch(() => project.peaks?.ready, scheduleDraw);

const observer = new ResizeObserver(([entry]) => (width.value = entry!.contentRect.width));
onMounted(() => observer.observe(strip.value!));
onBeforeUnmount(() => {
  observer.disconnect();
  cancelAnimationFrame(pending);
});
</script>

<template>
  <section aria-label="Línea de tiempo" class="flex flex-col gap-3">
    <h3 class="label">Línea de tiempo</h3>
    <div class="px-3.5">
      <div
        ref="strip"
        class="relative touch-pan-y rounded-md bg-background select-none"
        :style="{ height: `${height}px` }"
        @pointerdown="onPointerDown($event, 'seek')"
        @pointermove="onPointerMove"
        @pointerup="dragging = undefined"
        @pointercancel="dragging = undefined"
        @wheel="timeline.onWheel"
      >
        <canvas ref="canvas" class="absolute inset-0 size-full" aria-hidden="true" />
        <template v-for="{ number, time } in divisions" :key="number">
          <div
            v-if="visible(time)"
            class="pointer-events-none absolute inset-y-0 border-l border-dashed border-ring pl-1 text-xs text-muted-foreground"
            :style="{ left: `${percent(time)}%` }"
          >
            {{ number }}
          </div>
        </template>
        <template v-if="parts.isFree">
          <template v-for="(cut, index) in parts.cuts" :key="index">
            <div
              v-if="visible(cut)"
              role="slider"
              tabindex="0"
              :aria-label="`Corte ${index + 1}`"
              :aria-valuemin="project.start"
              :aria-valuemax="project.end"
              :aria-valuenow="cut"
              :aria-valuetext="formatTime(cut)"
              class="absolute inset-y-0 flex w-5 -translate-x-1/2 cursor-ew-resize touch-none justify-center"
              :style="{ left: `${percent(cut)}%` }"
              @pointerdown.stop="onPointerDown($event, index)"
              @keydown="onCutKey($event, index)"
            >
              <span class="h-full w-0.5 bg-primary" />
              <span
                class="absolute top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground"
              >
                <Scissors class="size-3.5" aria-hidden="true" />
              </span>
            </div>
          </template>
        </template>
        <template v-for="handle in handles" :key="handle.side">
          <div
            v-if="visible(handle.value)"
            role="slider"
            tabindex="0"
            :aria-label="handle.label"
            :aria-valuemin="handle.min"
            :aria-valuemax="handle.max"
            :aria-valuenow="handle.value"
            :aria-valuetext="formatTime(handle.value)"
            class="absolute inset-y-0 flex w-6 cursor-ew-resize touch-none"
            :class="handle.side === 'start' ? '-translate-x-full justify-end' : ''"
            :style="{ left: `${percent(handle.value)}%` }"
            @pointerdown.stop="onPointerDown($event, handle.side)"
            @keydown="onHandleKey($event, handle.side)"
          >
            <span
              class="flex h-full w-3.5 items-center justify-center bg-primary"
              :class="handle.side === 'start' ? 'rounded-l-md' : 'rounded-r-md'"
            >
              <span class="h-6 w-0.5 rounded-full bg-primary-foreground/60" />
            </span>
          </div>
        </template>
        <div
          v-if="visible(player.time)"
          class="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-destructive"
          :style="{ left: `${percent(player.time)}%` }"
        />
      </div>
      <div class="mt-2 flex justify-between text-xs text-muted-foreground tabular-nums">
        <span>{{ formatTime(view.start, 1) }}</span>
        <span v-if="project.info?.audio?.canDecode && (project.peaks?.ready ?? 0) < (project.peaks?.total ?? 1)">
          Dibujando la onda
        </span>
        <span>{{ formatTime(view.end, 1) }}</span>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <button type="button" class="button" :disabled="!project.validTrim" @click="player.toggle()">
        <component :is="player.playing ? Pause : Play" aria-hidden="true" />
        {{ player.playing ? 'Pausar' : project.info?.video ? 'Reproducir el corte' : 'Escuchar el corte' }}
      </button>
      <div class="ml-auto flex items-center gap-1">
        <button
          v-for="tool in tools"
          :key="tool.label"
          type="button"
          class="button button-ghost button-icon"
          :aria-label="tool.label"
          :title="tool.label"
          :disabled="tool.disabled"
          @click="tool.run"
        >
          <component :is="tool.icon" aria-hidden="true" />
        </button>
      </div>
    </div>
  </section>
</template>
