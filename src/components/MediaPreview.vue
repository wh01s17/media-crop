<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue';
import { usePlayer } from '../stores/player';
import { useProject } from '../stores/project';
import CropOverlay from './CropOverlay.vue';
import FitPreview from './FitPreview.vue';
import VideoControls from './VideoControls.vue';

const project = useProject();
const player = usePlayer();
const media = useTemplateRef<HTMLMediaElement>('media');
const failed = ref(false);

const fitting = computed(() => project.fitted && project.output === 'mp4' && !failed.value);

/** Caja con la forma exacta de la imagen, para colocar el marco en porcentajes, o del formato al ajustar. */
const box = computed(() => {
  const source = project.info?.video ?? { width: 1, height: 1 };
  const { width, height } = fitting.value ? project.videoOutput!.size : source;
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
      <template v-if="media && project.info?.video && project.output === 'mp4'">
        <FitPreview v-if="fitting" :video="media as HTMLVideoElement" :image="project.info.video" />
        <CropOverlay v-else-if="!project.fitted" />
      </template>
    </div>
    <VideoControls v-if="project.info?.video && !failed" />
    <p v-if="failed" class="mt-3 text-muted-foreground">
      Este navegador no puede reproducir el archivo, pero sí puedes cortarlo.
    </p>
  </div>
</template>
