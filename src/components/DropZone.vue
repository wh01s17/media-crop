<script setup lang="ts">
import { Upload } from '@lucide/vue';
import { ref } from 'vue';
import { useCue } from '../stores/cue';
import { droppedFiles } from './dropped-files';

const cue = useCue();
const over = ref(false);

function onFile(event: Event) {
  const input = event.target as HTMLInputElement;
  void cue.openFiles([...(input.files ?? [])]);
  input.value = '';
}

function onDrop(event: DragEvent) {
  over.value = false;
  const files = droppedFiles(event);
  if (files.length > 0) void cue.openFiles(files);
}
</script>

<template>
  <label
    class="flex min-h-[60dvh] cursor-pointer flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-input p-6 text-center transition-colors hover:bg-card has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
    :class="{ 'border-ring bg-card': over }"
    @dragover.prevent="over = true"
    @dragleave="over = false"
    @drop.prevent="onDrop"
  >
    <span class="flex size-12 items-center justify-center rounded-lg border bg-card">
      <Upload class="size-5" aria-hidden="true" />
    </span>
    <span class="flex flex-col gap-1">
      <template v-if="cue.waiting">
        <template v-if="cue.waiting.audioNames.length === 1">
          <span class="text-xl font-semibold tracking-tight">Ahora elige el audio de este CUE</span>
          <span class="text-muted-foreground">Busca «{{ cue.waiting.audioNames[0] }}» o su versión en otro formato.</span>
        </template>
        <template v-else>
          <span class="text-xl font-semibold tracking-tight">
            Ahora elige los {{ cue.waiting.audioNames.length }} audios
            {{ cue.waiting.files.length === 1 ? 'de este CUE' : `de estos ${cue.waiting.files.length} CUE` }}
          </span>
          <span class="text-muted-foreground">Selecciónalos todos a la vez, desde «{{ cue.waiting.audioNames[0] }}».</span>
        </template>
      </template>
      <template v-else>
        <span class="text-xl font-semibold tracking-tight">Suelta aquí un video o un audio</span>
        <span class="text-muted-foreground">
          Añade su archivo .cue para dividirlo en pistas, con todos los audios que nombre. Todo se queda en este equipo.
        </span>
      </template>
    </span>
    <span class="button button-main">Elegir archivo</span>
    <input
      type="file"
      multiple
      accept="video/*,audio/*,.mkv,.flac,.wv,.dsf,.dff,.cue"
      aria-label="Elige un video o un audio"
      class="sr-only"
      @change="onFile"
    />
  </label>
</template>
