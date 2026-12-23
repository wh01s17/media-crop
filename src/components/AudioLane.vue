<script setup lang="ts">
import { Trash2 } from '@lucide/vue';
import { computed, ref, useTemplateRef } from 'vue';
import { laneEnd, moveLane, slipLane, snap, trimLaneEnd, trimLaneStart, type Lane } from '../domain/mix';
import { formatTime } from '../domain/time';
import { useMix } from '../stores/mix';
import { usePlayer } from '../stores/player';
import { useProject } from '../stores/project';
import { useTimeline } from '../stores/timeline';
import LanePlayer from './LanePlayer.vue';
import TimeField from './TimeField.vue';
import WaveCanvas from './WaveCanvas.vue';

type Target = 'move' | 'start' | 'end' | 'seek' | 'slip';
const SNAP_PIXELS = 8;

const { lane } = defineProps<{ lane: Lane }>();
const project = useProject();
const player = usePlayer();
const mix = useMix();
const timeline = useTimeline();
const strip = useTemplateRef<HTMLElement>('strip');
const overview = useTemplateRef<HTMLElement>('overview');

const end = computed(() => laneEnd(lane));
/** La vista común, en segundos de este audio. */
const audioView = computed(() => ({
  start: timeline.view.start - lane.at + lane.from,
  end: timeline.view.end - lane.at + lane.from,
}));
const silent = computed(() => lane.enabled && (end.value <= project.start || lane.at >= project.end));
const hasWave = computed(() => !!lane.file || (!lane.canPreview && lane.enabled));
const percent = (value: number) => `${Math.round(value * 100)} %`;
const box = (from: number, to: number) => ({
  left: `${timeline.percent(from)}%`,
  width: `${((to - from) / timeline.span) * 100}%`,
});

const change = (next: Partial<Lane>) => Object.assign(lane, next);
const moveTo = (at: number) => change(moveLane(at, timeline.duration));
const startAt = (time: number) => change(trimLaneStart(lane, time));
const endAt = (time: number) => change(trimLaneEnd(lane, time));
const slipTo = (from: number) => change(slipLane(lane, from));

function setFrom(from: number) {
  const length = lane.to - lane.from;
  const start = Math.min(from, lane.duration - 0.01);
  change({ from: start, to: Math.min(lane.duration, start + length) });
}

const dragging = ref<Target>();
/** Distancia entre el puntero y el valor que se arrastra, para que no salte al cogerlo. */
let grab = 0;

const audioTimeAt = (clientX: number) => {
  const { left, width } = overview.value!.getBoundingClientRect();
  return ((clientX - left) / width) * lane.duration;
};

function onPointerDown(event: PointerEvent, target: Target) {
  if (event.button !== 0) return;
  dragging.value = target;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  if (target === 'slip') {
    const time = audioTimeAt(event.clientX);
    const inside = time >= lane.from && time <= lane.to;
    grab = inside ? time - lane.from : (lane.to - lane.from) / 2;
  } else {
    const value = { move: lane.at, start: lane.at, end: end.value, seek: 0 }[target];
    grab = target === 'seek' ? 0 : timeline.timeAt(event.clientX, strip.value!) - value;
  }
  onPointerMove(event);
}

function onPointerMove(event: PointerEvent) {
  if (!dragging.value) return;
  if (dragging.value === 'slip') return slipTo(audioTimeAt(event.clientX) - grab);
  const time = timeline.timeAt(event.clientX, strip.value!) - grab;
  if (dragging.value === 'seek') return player.seek(time);

  // Se pega al corte, al cabezal y a los extremos del video.
  const targets = [0, project.start, project.end, player.time, timeline.duration];
  const tolerance = (SNAP_PIXELS / strip.value!.clientWidth) * timeline.span;
  if (dragging.value === 'start') startAt(snap(time, targets, tolerance));
  else if (dragging.value === 'end') endAt(snap(time, targets, tolerance));
  else {
    const length = end.value - lane.at;
    const byStart = snap(time, targets, tolerance);
    moveTo(byStart !== time ? byStart : snap(time + length, targets, tolerance) - length);
  }
}

function onKey(event: KeyboardEvent, value: number, set: (value: number) => void) {
  const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
  if (!direction) return;
  set(value + direction * (event.shiftKey ? 1 : 0.01));
  event.preventDefault();
  event.stopPropagation();
}

const handles = computed(() => [
  { side: 'start' as const, label: `Principio de ${lane.name}`, value: lane.at, max: end.value, set: startAt },
  { side: 'end' as const, label: `Final de ${lane.name}`, value: end.value, max: lane.at + lane.duration - lane.from, set: endAt },
]);
</script>

<template>
  <li role="group" :aria-label="lane.name" class="flex flex-col gap-3 border-b px-[13px] py-3 last:border-0">
    <div class="flex flex-wrap items-center gap-x-6 gap-y-3">
      <label class="flex min-w-0 flex-1 basis-56 items-center gap-3">
        <input v-model="lane.enabled" type="checkbox" class="size-4 shrink-0 accent-primary" />
        <span class="flex min-w-0 flex-col">
          <span class="truncate font-medium" :title="lane.name">{{ lane.name }}</span>
          <span class="text-xs text-muted-foreground">
            <template v-if="silent">Queda fuera del corte: no se oirá</template>
            <template v-else-if="lane.file">Dura {{ formatTime(lane.duration, 0) }}</template>
            <template v-else>
              Del propio video{{ lane.canPreview ? '' : '. No suena aquí, pero sí en el video exportado' }}
            </template>
          </span>
        </span>
      </label>
      <div class="flex items-center gap-3">
        <label class="flex items-center gap-3">
          <span class="sr-only">Volumen</span>
          <input
            v-model.number="lane.volume"
            type="range"
            min="0"
            max="1"
            step="0.01"
            class="w-32 accent-primary"
            :disabled="!lane.enabled"
          />
          <span class="w-12 text-right text-muted-foreground tabular-nums">{{ percent(lane.volume) }}</span>
        </label>
        <button
          v-if="lane.file"
          type="button"
          class="button button-ghost button-icon"
          :aria-label="`Quitar ${lane.name}`"
          @click="mix.remove(lane.id)"
        >
          <Trash2 aria-hidden="true" />
        </button>
      </div>
    </div>

    <div
      v-if="hasWave"
      ref="strip"
      data-testid="lane-strip"
      class="relative h-20 touch-pan-y overflow-hidden rounded-md bg-background select-none"
      :class="{ 'opacity-50': !lane.enabled }"
      @pointerdown="onPointerDown($event, 'seek')"
      @pointermove="onPointerMove"
      @pointerup="dragging = undefined"
      @pointercancel="dragging = undefined"
      @wheel="timeline.onWheel"
    >
      <div class="absolute inset-y-0 rounded-md bg-secondary" :style="box(lane.at, end)" />
      <WaveCanvas
        :peaks="lane.peaks"
        :duration="lane.duration"
        :view="audioView"
        :from="lane.from"
        :to="lane.to"
        :gain="lane.volume"
      />
      <div
        v-if="lane.file"
        role="slider"
        tabindex="0"
        :aria-label="`Posición de ${lane.name}`"
        :aria-valuemin="0"
        :aria-valuemax="timeline.duration"
        :aria-valuenow="lane.at"
        :aria-valuetext="formatTime(lane.at)"
        class="absolute inset-y-0 touch-none rounded-md border border-ring -outline-offset-2"
        :class="dragging === 'move' ? 'cursor-grabbing' : 'cursor-grab'"
        :style="box(lane.at, end)"
        @pointerdown.stop="onPointerDown($event, 'move')"
        @keydown="onKey($event, lane.at, moveTo)"
      />
      <template v-if="lane.file">
        <div
          v-for="handle in handles"
          :key="handle.side"
          role="slider"
          tabindex="0"
          :aria-label="handle.label"
          :aria-valuemin="0"
          :aria-valuemax="handle.max"
          :aria-valuenow="handle.value"
          :aria-valuetext="formatTime(handle.value)"
          class="absolute inset-y-0 flex w-5 cursor-ew-resize touch-none -outline-offset-2"
          :class="handle.side === 'end' ? '-translate-x-full justify-end' : ''"
          :style="{ left: `${timeline.percent(handle.value)}%` }"
          @pointerdown.stop="onPointerDown($event, handle.side)"
          @keydown="onKey($event, handle.value, handle.set)"
        >
          <span
            class="flex h-full w-2.5 items-center justify-center bg-primary"
            :class="handle.side === 'start' ? 'rounded-l-md' : 'rounded-r-md'"
          >
            <span class="h-5 w-0.5 rounded-full bg-primary-foreground/60" />
          </span>
        </div>
      </template>
      <!-- Lo que queda fuera del corte no se exporta. -->
      <div class="pointer-events-none absolute inset-y-0 bg-card/70" :style="box(0, project.start)" />
      <div class="pointer-events-none absolute inset-y-0 bg-card/70" :style="box(project.end, timeline.duration)" />
      <div
        v-if="timeline.visible(player.time)"
        class="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-destructive"
        :style="{ left: `${timeline.percent(player.time)}%` }"
      />
    </div>

    <template v-if="lane.file">
      <div class="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div class="flex min-w-0 flex-1 basis-64 flex-col gap-2">
          <span class="flex flex-wrap justify-between gap-x-3">
            <span class="label">Parte que suena</span>
            <span class="text-muted-foreground tabular-nums">
              {{ formatTime(lane.from, 1) }} a {{ formatTime(lane.to, 1) }} de {{ formatTime(lane.duration, 1) }}
            </span>
          </span>
          <div
            ref="overview"
            role="slider"
            tabindex="0"
            :aria-label="`Parte que suena de ${lane.name}`"
            :aria-valuemin="0"
            :aria-valuemax="lane.duration - (lane.to - lane.from)"
            :aria-valuenow="lane.from"
            :aria-valuetext="`${formatTime(lane.from)} a ${formatTime(lane.to)}`"
            title="Arrastra para elegir otra parte del audio"
            class="relative h-9 touch-none overflow-hidden rounded-md bg-background text-muted-foreground select-none"
            :class="dragging === 'slip' ? 'cursor-grabbing' : 'cursor-grab'"
            @pointerdown="onPointerDown($event, 'slip')"
            @pointermove="onPointerMove"
            @pointerup="dragging = undefined"
            @pointercancel="dragging = undefined"
            @keydown="onKey($event, lane.from, slipTo)"
          >
            <WaveCanvas
              :peaks="lane.peaks"
              :duration="lane.duration"
              :view="{ start: 0, end: lane.duration }"
              :from="0"
              :to="lane.duration"
              :gain="1"
            />
            <div
              class="absolute inset-y-0 min-w-1 rounded-md border-2 border-primary bg-primary/20"
              :style="{
                left: `${(lane.from / lane.duration) * 100}%`,
                width: `${((lane.to - lane.from) / lane.duration) * 100}%`,
              }"
            />
          </div>
        </div>
        <div class="flex flex-wrap gap-3">
          <TimeField label="Entra en" :value="lane.at" :max="timeline.duration" @change="moveTo" />
          <TimeField label="Desde el" :value="lane.from" :max="lane.duration" @change="setFrom" />
          <TimeField label="Hasta el" :value="lane.to" :max="lane.duration" @change="endAt(lane.at + $event - lane.from)" />
        </div>
      </div>
      <LanePlayer :lane="lane" />
    </template>
  </li>
</template>
