<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { usePlayer } from '../stores/player';
import { useProject } from '../stores/project';

const project = useProject();
const player = usePlayer();
const media = useTemplateRef<HTMLMediaElement>('media');
const failed = ref(false);

onMounted(() => player.attach(media.value ?? undefined));
onBeforeUnmount(() => player.attach(undefined));
</script>

<template>
  <div v-show="project.info?.video || failed">
    <component
      :is="project.info?.video ? 'video' : 'audio'"
      ref="media"
      :src="project.previewUrl"
      preload="auto"
      playsinline
      class="mx-auto max-h-[45vh] max-w-full rounded-lg bg-black"
      @play="player.onPlay"
      @pause="player.onPause"
      @error="failed = true"
    />
    <p v-if="failed" class="text-muted-foreground">
      Este navegador no puede reproducir el archivo, pero sí puedes cortarlo.
    </p>
  </div>
</template>
