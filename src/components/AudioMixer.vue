<script setup lang="ts">
import { Music, Plus, Trash2 } from '@lucide/vue';
import { computed, onBeforeUnmount, watchEffect } from 'vue';
import { formatTime } from '../domain/time';
import { useMix } from '../stores/mix';
import { usePlayer } from '../stores/player';
import { useProject } from '../stores/project';
import LanePlayer from './LanePlayer.vue';
import TimeField from './TimeField.vue';

const project = useProject();
const player = usePlayer();
const mix = useMix();
const length = computed(() => Math.max(0, project.end - project.start));

/** El video solo reproduce su pista principal: su volumen es el de esa pista. */
watchEffect(() => {
  const main = mix.lanes.find(({ file, canPreview }) => !file && canPreview);
  if (!player.element || !main) return;
  player.element.volume = main.volume;
  player.element.muted = !main.enabled;
});
/** Sin mezclador se exporta el audio original, así que vuelve a sonar entero. */
onBeforeUnmount(() => {
  if (!player.element) return;
  player.element.volume = 1;
  player.element.muted = false;
});

function onFiles(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  input.value = '';
  void mix.add(files);
}
const percent = (value: number) => `${Math.round(value * 100)} %`;
</script>

<template>
  <section class="rounded-lg border" aria-label="Audio del video exportado">
    <div class="flex items-center justify-between gap-3 border-b py-3 pr-3 pl-4">
      <h3 class="flex items-center gap-2 font-medium">
        <Music class="size-4" aria-hidden="true" />
        Audio
      </h3>
      <label class="button has-focus-visible:outline-2 has-focus-visible:outline-ring">
        <Plus aria-hidden="true" />
        Añadir audio
        <input
          type="file"
          multiple
          accept="audio/*,.flac,.wv,.dsf,.dff"
          class="sr-only"
          :disabled="project.status !== 'idle'"
          @change="onFiles"
        />
      </label>
    </div>

    <p v-if="!mix.active.length" class="px-4 py-3 text-muted-foreground">El video se exportará sin sonido.</p>

    <ul>
      <li
        v-for="lane in mix.lanes"
        :key="lane.id"
        role="group"
        :aria-label="lane.name"
        class="flex flex-wrap items-center gap-x-6 gap-y-3 border-b px-4 py-3 last:border-0"
      >
        <label class="flex min-w-0 flex-1 basis-56 items-center gap-3">
          <input v-model="lane.enabled" type="checkbox" class="size-4 shrink-0 accent-primary" />
          <span class="flex min-w-0 flex-col">
            <span class="truncate font-medium" :title="lane.name">{{ lane.name }}</span>
            <span class="text-xs text-muted-foreground">
              {{ lane.file ? `Dura ${formatTime(lane.duration, 0)}` : 'Del propio video'
              }}{{ lane.canPreview ? '' : '. No suena aquí, pero sí en el video exportado' }}
            </span>
          </span>
        </label>
        <div v-if="lane.file" class="flex gap-3">
          <TimeField label="Entra en" :value="lane.at" :max="length" @change="lane.at = $event" />
          <TimeField label="Desde el" :value="lane.from" :max="lane.duration" @change="lane.from = $event" />
        </div>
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
        <LanePlayer v-if="lane.file" :lane="lane" />
      </li>
    </ul>

    <fieldset v-if="mix.active.length > 1" class="flex flex-wrap items-center gap-x-6 gap-y-2 border-t px-4 py-3">
      <legend class="sr-only">Cómo se guarda el audio</legend>
      <label class="flex items-center gap-2">
        <input v-model="mix.separate" type="radio" :value="false" class="size-4 accent-primary" />
        Mezclar en una pista
      </label>
      <label class="flex items-center gap-2">
        <input v-model="mix.separate" type="radio" :value="true" class="size-4 accent-primary" />
        Pistas separadas
      </label>
      <p v-if="mix.separate" class="text-muted-foreground">Las redes sociales suelen reproducir solo la primera.</p>
    </fieldset>
  </section>
</template>
