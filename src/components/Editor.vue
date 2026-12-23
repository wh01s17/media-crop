<script setup lang="ts">
import { ChevronDown, Disc3, Download, X } from '@lucide/vue';
import { computed, onBeforeUnmount, onMounted } from 'vue';
import { formatTime } from '../domain/time';
import { warningMessages } from '../messages';
import { useCue } from '../stores/cue';
import { useMix } from '../stores/mix';
import { useParts } from '../stores/parts';
import { usePlayer } from '../stores/player';
import { useProject } from '../stores/project';
import AudioMixer from './AudioMixer.vue';
import CueTrackList from './CueTrackList.vue';
import MediaPreview from './MediaPreview.vue';
import PresetPicker from './PresetPicker.vue';
import TimeField from './TimeField.vue';
import VideoParts from './VideoParts.vue';
import Waveform from './Waveform.vue';

const project = useProject();
const player = usePlayer();
const cue = useCue();
const mix = useMix();
const parts = useParts();
const duration = computed(() => project.info?.duration ?? 0);
const outputs = computed(() => [
  ...(project.info?.video ? ['mp4'] : []),
  ...(project.info?.audio ? ['flac', 'wv', 'wav', 'mp3', 'm4a'] : []),
]);

const exportVideo = () =>
  parts.active ? parts.exportParts(mix.createMix()) : project.exportFile(mix.createMix());

function onCue(event: Event) {
  const input = event.target as HTMLInputElement;
  void cue.openFiles([...(input.files ?? [])]);
  input.value = '';
}

const kilohertz = (rate: number) => `${(rate / 1000).toLocaleString('es')} kHz`;
const reducedDecibels = computed(() => {
  const gain = project.info?.audio?.gain ?? 1;
  return gain < 1 ? (-20 * Math.log10(gain)).toLocaleString('es', { maximumFractionDigits: 1 }) : null;
});

/** Atajos globales, salvo cuando se escribe o se usa un control. */
function onKey(event: KeyboardEvent) {
  const target = event.target as HTMLElement;
  if (event.ctrlKey || event.metaKey || event.altKey || target.closest('input, select, button, a, dialog, [role=slider]')) return;
  const step = event.shiftKey ? 1 : 0.1;
  switch (event.key.toLowerCase()) {
    case ' ':
      player.toggle();
      break;
    case 'i':
      if (player.time < project.end) project.setStart(player.time);
      break;
    case 'o':
      if (player.time > project.start) project.setEnd(player.time);
      break;
    case 'arrowleft':
      player.seek(player.time - step);
      break;
    case 'arrowright':
      player.seek(player.time + step);
      break;
    default:
      return;
  }
  event.preventDefault();
}
onMounted(() => window.addEventListener('keydown', onKey));
onBeforeUnmount(() => window.removeEventListener('keydown', onKey));
</script>

<template>
  <section class="card" :aria-label="project.file?.name">
    <div class="flex items-center justify-between gap-4 border-b py-3 pr-3 pl-6">
      <div class="min-w-0">
        <h2 class="truncate text-base font-semibold" data-testid="file-name">{{ project.file?.name }}</h2>
        <p class="text-muted-foreground">
          {{ project.info?.container }}, {{ formatTime(duration, 0)
          }}<template v-if="project.info?.video">, {{ project.info.video.width }}×{{ project.info.video.height }}</template>
        </p>
      </div>
      <div class="flex shrink-0 items-center gap-1">
        <label
          v-if="project.info?.audio && !project.info.video && !cue.sheet"
          class="button button-ghost has-focus-visible:outline-2 has-focus-visible:outline-ring"
        >
          <Disc3 aria-hidden="true" />
          Añadir CUE
          <input type="file" multiple accept=".cue" class="sr-only" :disabled="project.status !== 'idle'" @change="onCue" />
        </label>
        <button type="button" class="button button-ghost" @click="project.close()">
          <X aria-hidden="true" />
          Cerrar
        </button>
      </div>
    </div>

    <div class="flex flex-col gap-6 p-6">
      <p v-if="cue.extras.length && !cue.sheet" class="rounded-lg border px-4 py-3">
        Solo se edita un audio a la vez. Añade el CUE del álbum para usar también {{ cue.extras.length === 1 ? 'el otro' : `los otros ${cue.extras.length}` }}.
      </p>
      <p v-for="warning in project.info?.warnings" :key="warning" class="rounded-lg border px-4 py-3">
        {{ warningMessages[warning] }}
      </p>
      <p v-if="reducedDecibels" class="rounded-lg border px-4 py-3">
        El original supera el volumen máximo de PCM. Se exportará {{ reducedDecibels }} dB más bajo para que no
        distorsione.
      </p>
      <label v-if="project.info?.dsd" class="flex flex-wrap items-center gap-3">
        <span class="label">Frecuencia de conversión</span>
        <span class="relative">
          <select
            :value="project.info.audio?.sampleRate"
            class="field w-full appearance-none pr-9"
            :disabled="project.status !== 'idle'"
            @change="cue.convertDsd(Number(($event.target as HTMLSelectElement).value))"
          >
            <option v-for="rate in project.info.dsd.outputRates" :key="rate" :value="rate" class="bg-card">
              {{ kilohertz(rate) }}
            </option>
          </select>
          <ChevronDown
            class="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 opacity-50"
            aria-hidden="true"
          />
        </span>
        <span class="text-muted-foreground">Al cambiarla se vuelve a convertir el archivo.</span>
      </label>
      <MediaPreview :key="project.previewUrl" />
      <PresetPicker v-if="project.info?.video && project.output === 'mp4'" />
      <Waveform :key="`onda-${project.previewUrl}`" />
      <VideoParts v-if="parts.available" />
      <AudioMixer v-if="project.info?.video && project.output === 'mp4'" />
    </div>

    <form class="flex flex-wrap items-end gap-4 border-t p-6" @submit.prevent="exportVideo">
      <TimeField label="Inicio" :value="project.start" :max="duration" @change="project.setStart" />
      <TimeField label="Fin" :value="project.end" :max="duration" @change="project.setEnd" />
      <p class="flex h-9 items-center text-muted-foreground tabular-nums" data-testid="length">
        <template v-if="project.validTrim">Dura {{ formatTime(project.end - project.start) }}</template>
        <span v-else class="text-destructive">El fin debe ir después del inicio</span>
      </p>
      <div class="flex flex-wrap items-end gap-4 sm:ml-auto">
        <label class="flex flex-col gap-2">
          <span class="label">Formato</span>
          <span class="relative">
            <select v-model="project.output" class="field w-full appearance-none pr-9">
              <option v-for="format in outputs" :key="format" :value="format" class="bg-card">
                {{ format === 'mp4' ? 'MP4 (video)' : format.toUpperCase() }}
              </option>
            </select>
            <ChevronDown
              class="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 opacity-50"
              aria-hidden="true"
            />
          </span>
        </label>
        <button type="submit" class="button button-main" :disabled="!project.canExport">
          <Download aria-hidden="true" />
          Exportar{{ parts.active ? ` ${parts.parts.length} partes` : '' }}
        </button>
      </div>
    </form>
  </section>
  <CueTrackList v-if="cue.sheet" />
  <p class="hidden text-center text-xs text-muted-foreground sm:block">
    <kbd class="rounded border bg-secondary px-1.5 py-0.5 font-sans">Espacio</kbd> {{ project.info?.video ? 'reproducir' : 'escuchar' }} el corte,
    <kbd class="rounded border bg-secondary px-1.5 py-0.5 font-sans">I</kbd> marcar inicio,
    <kbd class="rounded border bg-secondary px-1.5 py-0.5 font-sans">O</kbd> marcar fin,
    <kbd class="rounded border bg-secondary px-1.5 py-0.5 font-sans">← →</kbd> mover el cabezal
  </p>
</template>
