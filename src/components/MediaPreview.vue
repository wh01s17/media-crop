<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { usePlayer } from '../stores/player';
import { useProject } from '../stores/project';
import CropOverlay from './CropOverlay.vue';

const project = useProject();
const player = usePlayer();
const media = useTemplateRef<HTMLMediaElement>('media');
const failed = ref(false);

/** Caja con la forma exacta de la imagen: el marco se coloca en porcentajes sobre ella. */
const box = computed(() => {
  const { width, height } = project.info?.video ?? { width: 1, height: 1 };
  return { aspectRatio: `${width} / ${height}`, width: `min(100%, 55vh * ${width / height})` };
});

onMounted(() => player.attach(media.value ?? undefined));
onBeforeUnmount(() => player.attach(undefined));
</script>

<template>
  <div v-show="project.info?.video || failed">
    <div v-show="project.info?.video" class="relative mx-auto" :style="box">
      <component
        :is="project.info?.video ? 'video' : 'audio'"
        ref="media"
        :src="project.previewUrl"
        preload="auto"
        playsinline
        class="size-full rounded-lg bg-black"
        @play="player.onPlay"
        @pause="player.onPause"
        @error="failed = true"
      />
      <CropOverlay v-if="project.info?.video && project.output === 'mp4'" />
    </div>
    <p v-if="failed" class="mt-3 text-muted-foreground">
      Este navegador no puede reproducir el archivo, pero sí puedes cortarlo.
    </p>
  </div>
</template>
