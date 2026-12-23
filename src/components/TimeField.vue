<script setup lang="ts">
import { ref, useId, watch } from 'vue';
import { formatTime, parseTime } from '../domain/time';

const props = defineProps<{ label: string; value: number; max: number }>();
const emit = defineEmits<{ change: [seconds: number] }>();

const id = useId();
const text = ref('');
const invalid = ref(false);

function reset() {
  text.value = formatTime(props.value);
  invalid.value = false;
}
watch(() => props.value, reset, { immediate: true });

function commit() {
  // Sin cambios no se toca el valor: el texto solo muestra milésimas.
  if (text.value === formatTime(props.value)) return reset();
  const seconds = parseTime(text.value);
  invalid.value = seconds === null;
  if (seconds === null) return;
  emit('change', Math.min(seconds, props.max));
  reset();
}

function nudge(event: KeyboardEvent, direction: number) {
  event.preventDefault();
  const step = event.shiftKey ? 1 : 0.01;
  emit('change', Math.min(props.max, Math.max(0, props.value + direction * step)));
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <label :for="id" class="label">{{ label }}</label>
    <input
      :id="id"
      v-model="text"
      type="text"
      autocomplete="off"
      class="field w-32 tabular-nums"
      :aria-invalid="invalid"
      :aria-describedby="invalid ? `${id}-error` : undefined"
      @change="commit"
      @keydown.up="nudge($event, 1)"
      @keydown.down="nudge($event, -1)"
    />
    <span v-if="invalid" :id="`${id}-error`" class="max-w-32 text-xs text-destructive">Escríbelo como 1:23.5</span>
  </div>
</template>
