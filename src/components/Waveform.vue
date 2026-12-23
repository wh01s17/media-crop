<script setup lang="ts">
import { ChevronLeft, ChevronRight, Maximize2, Pause, Play, ZoomIn, ZoomOut } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue';
import { formatTime } from '../domain/time';
import { MIN_VIEW_SECONDS, panView, zoomView, type View } from '../domain/view';
import { useCue } from '../stores/cue';
import { usePlayer } from '../stores/player';
import { useProject } from '../stores/project';

const HEIGHT = 180;
const MIN_SELECTION = 0.01;

const project = useProject();
const player = usePlayer();
const cue = useCue();
/** Límites entre pistas, en segundos. */
const divisions = computed(() =>
  cue.tracks
    .filter(({ fileIndex }) => fileIndex === cue.currentIndex)
    .slice(1)
    .map(({ number, startSample }) => ({ number, time: startSample / project.info!.audio!.sampleRate })),
);
const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
const strip = useTemplateRef<HTMLElement>('strip');
const width = ref(0);
const duration = computed(() => project.info?.duration ?? 0);
const view = ref<View>({ start: 0, end: duration.value });
const span = computed(() => view.value.end - view.value.start);
const zoomed = computed(() => span.value < duration.value - 1e-6);

const percent = (seconds: number) => ((seconds - view.value.start) / span.value) * 100;
const timeAt = (clientX: number) => {
  const box = strip.value!.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
  return view.value.start + ratio * span.value;
};
const visible = (seconds: number) => seconds >= view.value.start - 1e-9 && seconds <= view.value.end + 1e-9;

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

let dragging: 'start' | 'end' | 'seek' | undefined;

function onPointerDown(event: PointerEvent, target: 'start' | 'end' | 'seek') {
  if (event.button !== 0) return;
  dragging = target;
  strip.value!.setPointerCapture(event.pointerId);
  onPointerMove(event);
}

function onPointerMove(event: PointerEvent) {
  if (!dragging) return;
  if (dragging === 'seek') player.seek(timeAt(event.clientX));
  else move(dragging, timeAt(event.clientX));
}

const zoom = (factor: number, anchor = player.time) => {
  const center = visible(anchor) ? anchor : (view.value.start + view.value.end) / 2;
  view.value = zoomView(view.value, factor, center, duration.value);
};

const pan = (seconds: number) => (view.value = panView(view.value, seconds, duration.value));

const tools = computed(() => [
  { label: 'Atrás', icon: ChevronLeft, disabled: view.value.start <= 0, run: () => pan(-span.value / 2) },
  { label: 'Adelante', icon: ChevronRight, disabled: view.value.end >= duration.value, run: () => pan(span.value / 2) },
  { label: 'Alejar', icon: ZoomOut, disabled: !zoomed.value, run: () => zoom(2) },
  { label: 'Acercar', icon: ZoomIn, disabled: span.value <= MIN_VIEW_SECONDS, run: () => zoom(0.5) },
  {
    label: 'Ver todo',
    icon: Maximize2,
    disabled: !zoomed.value,
    run: () => (view.value = { start: 0, end: duration.value }),
  },
]);

function onWheel(event: WheelEvent) {
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault();
    zoom(Math.exp(event.deltaY * 0.005), timeAt(event.clientX));
  } else if (zoomed.value && (event.deltaX || event.shiftKey)) {
    event.preventDefault();
    const delta = event.deltaX || event.deltaY;
    view.value = panView(view.value, (delta / width.value) * span.value, duration.value);
  }
}

function draw() {
  const element = canvas.value;
  if (!element || !width.value) return;
  const ratio = window.devicePixelRatio;
  element.width = Math.round(width.value * ratio);
  element.height = Math.round(HEIGHT * ratio);
  const context = element.getContext('2d')!;
  context.scale(ratio, ratio);

  const styles = getComputedStyle(element);
  const color = (name: string) => styles.getPropertyValue(`--color-${name}`);
  const x = (seconds: number) => (percent(seconds) / 100) * width.value;
  const from = Math.max(0, Math.min(width.value, x(project.start)));
  const to = Math.max(from, Math.min(width.value, x(project.end)));

  piece(0, from, 'transparent', color('muted-foreground'), 0.4);
  piece(from, to, color('secondary'), color('foreground'), 1);
  piece(to, width.value, 'transparent', color('muted-foreground'), 0.4);

  function piece(left: number, right: number, background: string, wave: string, opacity: number) {
    if (right <= left) return;
    context.globalAlpha = opacity;
    context.fillStyle = background;
    context.fillRect(left, 0, right - left, HEIGHT);
    context.fillStyle = wave;
    const peaks = project.peaks;
    const middle = HEIGHT / 2;
    for (let column = Math.floor(left); column < right; column++) {
      let low = 0;
      let high = 0;
      if (peaks) {
        const perPixel = (span.value / width.value / duration.value) * peaks.total;
        const first = Math.floor((view.value.start / duration.value) * peaks.total + column * perPixel);
        const last = Math.min(peaks.ready, Math.max(first + 1, Math.ceil(first + perPixel)));
        for (let i = first; i < last; i++) {
          low = Math.min(low, peaks.data[i * 2]!);
          high = Math.max(high, peaks.data[i * 2 + 1]!);
        }
      }
      const y = middle - high * (HEIGHT / 2 - 10);
      const height = Math.max(1, (high - low) * (HEIGHT / 2 - 10));
      const start = Math.max(left, column);
      context.fillRect(start, y, Math.min(right, column + 1) - start, height);
    }
    context.globalAlpha = 1;
  }
}

let pending = 0;
const scheduleDraw = () => {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(draw);
};
watch([() => project.start, () => project.end, () => project.peaks, view, width], scheduleDraw);
// `triggerRef` avisa de los picos nuevos aunque el objeto sea el mismo.
watch(() => project.peaks?.ready, scheduleDraw);

// Al reproducir con zoom, la vista sigue al cabezal.
watch(
  () => player.time,
  (time) => {
    if (player.playing && !visible(time)) view.value = panView(view.value, time - view.value.start, duration.value);
  },
);

const observer = new ResizeObserver(([entry]) => (width.value = entry!.contentRect.width));
onMounted(() => observer.observe(strip.value!));
onBeforeUnmount(() => {
  observer.disconnect();
  cancelAnimationFrame(pending);
});
</script>

<template>
  <section aria-label="Línea de tiempo" class="flex flex-col gap-3">
    <div class="px-3.5">
      <div
        ref="strip"
        class="relative touch-pan-y rounded-md bg-background select-none"
        :style="{ height: `${HEIGHT}px` }"
        @pointerdown="onPointerDown($event, 'seek')"
        @pointermove="onPointerMove"
        @pointerup="dragging = undefined"
        @pointercancel="dragging = undefined"
        @wheel="onWheel"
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
        {{ player.playing ? 'Pausar' : 'Escuchar el corte' }}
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
