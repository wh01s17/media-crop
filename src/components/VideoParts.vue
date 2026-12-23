<script setup lang="ts">
import { Play, Scissors, X } from '@lucide/vue';
import { PART_LENGTHS } from '../domain/parts';
import { formatTime } from '../domain/time';
import { useParts } from '../stores/parts';
import { usePlayer } from '../stores/player';
import { useProject } from '../stores/project';
import TimeField from './TimeField.vue';

const project = useProject();
const player = usePlayer();
const parts = useParts();
const OPTIONS = [
  { id: 'none', name: 'Sin dividir', detail: 'Un solo video' },
  ...PART_LENGTHS.map(({ id, name, seconds }) => ({ id, name, detail: `Cada ${formatTime(seconds, 0)}` })),
  { id: 'free', name: 'Corte libre', detail: 'Donde quieras' },
];
</script>

<template>
  <section class="flex flex-col gap-4" aria-label="Dividir en partes">
    <fieldset>
      <legend class="label mb-2">Dividir en partes</legend>
      <div class="flex flex-wrap gap-2">
        <label
          v-for="option in OPTIONS"
          :key="option.id"
          class="flex cursor-pointer flex-col rounded-md border border-input px-3 py-2 leading-tight transition-colors hover:bg-secondary has-checked:border-primary has-checked:bg-secondary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
        >
          <input
            type="radio"
            name="parts"
            class="sr-only"
            :value="option.id"
            :checked="parts.mode === option.id"
            @change="parts.setMode(option.id)"
          />
          <span class="font-medium">{{ option.name }}</span>
          <span class="text-xs text-muted-foreground">{{ option.detail }}</span>
        </label>
      </div>
    </fieldset>

    <div v-if="parts.isFree" class="flex flex-wrap items-end gap-4">
      <button type="button" class="button" @click="parts.add(player.time)">
        <Scissors aria-hidden="true" />
        Añadir un corte
      </button>
      <TimeField
        label="Cortar cada"
        :value="parts.every"
        :max="project.info!.duration"
        @change="parts.divideEvery"
      />
    </div>
    <p v-if="parts.isFree" class="text-muted-foreground">
      Mueve los cortes arrastrando sus líneas blancas en la línea de tiempo de arriba. Cada corte nuevo se pone en la
      línea roja o, si está fuera del tramo, en el medio de la parte más larga.
    </p>

    <ol v-if="parts.active" class="relative flex max-h-60 flex-wrap gap-2 overflow-y-auto" aria-label="Partes">
      <li v-for="(part, index) in parts.parts" :key="index" class="flex items-center rounded-md border">
        <button
          type="button"
          class="button button-ghost gap-2.5 px-3 font-normal tabular-nums"
          :aria-label="`Reproducir la parte ${index + 1}`"
          @click="player.playRange(part)"
        >
          <Play aria-hidden="true" />
          <span class="font-medium">{{ index + 1 }}</span>
          <span>{{ formatTime(part.start, 1) }} a {{ formatTime(part.end, 1) }}</span>
          <span class="text-muted-foreground">{{ formatTime(part.end - part.start, 1) }}</span>
        </button>
        <button
          v-if="parts.isFree && index > 0"
          type="button"
          class="button button-ghost button-icon"
          :aria-label="`Quitar el corte entre las partes ${index} y ${index + 1}`"
          @click="parts.remove(index - 1)"
        >
          <X aria-hidden="true" />
        </button>
      </li>
    </ol>
    <p v-else-if="parts.mode !== 'none' && !parts.isFree" class="text-muted-foreground">
      Tu corte ya cabe en una sola parte.
    </p>
  </section>
</template>
