<script setup lang="ts">
import { Music, Plus } from '@lucide/vue';
import { onBeforeUnmount, watchEffect } from 'vue';
import { useMix } from '../stores/mix';
import { usePlayer } from '../stores/player';
import { useProject } from '../stores/project';
import AudioLane from './AudioLane.vue';

const project = useProject();
const player = usePlayer();
const mix = useMix();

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
      <AudioLane v-for="lane in mix.lanes" :key="lane.id" :lane="lane" />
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
