<script setup lang="ts">
import { Pause, Play } from '@lucide/vue';
import { formatTime } from '../domain/time';
import { usePlayer } from '../stores/player';
import { useProject } from '../stores/project';

/** Controles del video entero; el corte y las partes tienen los suyos junto a la línea de tiempo. */
const player = usePlayer();
const project = useProject();
</script>

<template>
  <div class="mx-auto mt-4 flex max-w-2xl items-center gap-4" role="group" aria-label="Controles del video">
    <button
      type="button"
      class="button button-main button-icon"
      :aria-label="player.playing ? 'Pausar el video' : 'Reproducir el video'"
      :title="player.playing ? 'Pausar' : 'Reproducir el video entero'"
      @click="player.toggleAll()"
    >
      <component :is="player.playing ? Pause : Play" aria-hidden="true" />
    </button>
    <input
      type="range"
      min="0"
      step="0.01"
      :max="project.info!.duration"
      :value="player.time"
      aria-label="Posición del video"
      :aria-valuetext="formatTime(player.time, 1)"
      class="min-w-0 flex-1 cursor-pointer accent-primary"
      @input="player.seek(Number(($event.target as HTMLInputElement).value))"
    />
    <span class="text-muted-foreground tabular-nums">
      {{ formatTime(player.time, 1) }} / {{ formatTime(project.info!.duration, 1) }}
    </span>
  </div>
</template>
