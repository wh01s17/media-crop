<script setup lang="ts">
import { onBeforeUnmount, useTemplateRef, watch, watchEffect } from 'vue';
import { laneTime, type Lane } from '../domain/mix';
import { usePlayer } from '../stores/player';
import { useProject } from '../stores/project';

/** Hace sonar un audio añadido al ritmo del video. */
const props = defineProps<{ lane: Lane }>();
const project = useProject();
const player = usePlayer();
const audio = useTemplateRef<HTMLAudioElement>('audio');
/** Desfase a partir del cual se corrige la posición; corregir de más se oiría a saltos. */
const TOLERANCE = 0.12;

watch(
  () => [player.time, player.playing, project.start, props.lane.at, props.lane.from, props.lane.enabled],
  () => {
    const element = audio.value;
    if (!element) return;
    const time = laneTime(props.lane, player.time - project.start);
    if (time === null || !player.playing || !props.lane.enabled) return element.pause();
    if (element.paused || Math.abs(element.currentTime - time) > TOLERANCE) element.currentTime = time;
    if (element.paused) element.play().catch(() => {});
  },
  { flush: 'post' },
);
watchEffect(() => {
  if (audio.value) audio.value.volume = props.lane.volume;
});
onBeforeUnmount(() => audio.value?.pause());
</script>

<template>
  <audio ref="audio" :src="lane.previewUrl" preload="auto" class="hidden" />
</template>
