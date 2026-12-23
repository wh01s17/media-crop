<script setup lang="ts">
import { Maximize, Minus, Plus } from '@lucide/vue';
import { computed } from 'vue';
import { scaleCrop } from '../domain/crop';
import { PRESET_GROUPS, PRESETS, presetRatio, type Preset } from '../domain/presets';
import { useProject } from '../stores/project';

const project = useProject();

/** Silueta de la proporción, dentro de un cuadrado de 1 rem. */
function shape(preset: Preset) {
  const { width, height } = presetRatio(preset) ?? { width: 1, height: 1 };
  const side = Math.max(width, height);
  return { width: `${width / side}rem`, height: `${height / side}rem` };
}

const pixels = ({ width, height }: { width: number; height: number }) => `${width}×${height}`;
const tooLong = computed(() => {
  const { limit } = project.preset;
  return limit && project.validTrim && project.end - project.start > limit.seconds + 0.05 ? limit.message : null;
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <fieldset v-for="group in PRESET_GROUPS" :key="group.id">
      <legend class="label mb-2">{{ group.name }}</legend>
      <div class="flex flex-wrap gap-2">
        <label
          v-for="preset in PRESETS.filter((option) => option.group === group.id)"
          :key="preset.id"
          class="flex cursor-pointer items-center gap-2.5 rounded-md border border-input px-3 py-2 transition-colors hover:bg-secondary has-checked:border-primary has-checked:bg-secondary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
        >
          <input
            type="radio"
            name="preset"
            class="sr-only"
            :value="preset.id"
            :checked="project.preset.id === preset.id"
            @change="project.setPreset(preset.id)"
          />
          <span class="flex size-4 items-center justify-center" aria-hidden="true">
            <span
              class="rounded-xs border-[1.5px] border-current"
              :class="{ 'border-dashed': !presetRatio(preset) }"
              :style="shape(preset)"
            />
          </span>
          <span class="flex flex-col leading-tight">
            <span class="font-medium">{{ preset.name }}</span>
            <span class="text-xs text-muted-foreground">{{ preset.use }}</span>
          </span>
        </label>
      </div>
    </fieldset>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-muted-foreground tabular-nums" data-testid="output-size">
        Se exporta a {{ pixels(project.videoOutput!.size) }}<template v-if="project.enlarged"
          >. El recorte tiene {{ pixels(project.enlarged) }} y al ampliarlo pierde nitidez</template
        >
      </p>
      <div class="flex gap-1">
        <button
          type="button"
          class="button button-ghost button-icon"
          aria-label="Reducir el marco"
          @click="project.crop = scaleCrop(project.crop, 0.9)"
        >
          <Minus aria-hidden="true" />
        </button>
        <button
          type="button"
          class="button button-ghost button-icon"
          aria-label="Ampliar el marco"
          @click="project.crop = scaleCrop(project.crop, 1 / 0.9)"
        >
          <Plus aria-hidden="true" />
        </button>
        <button type="button" class="button button-ghost" @click="project.setPreset(project.preset.id)">
          <Maximize aria-hidden="true" />
          Centrar
        </button>
      </div>
    </div>

    <p v-if="tooLong" role="note" class="rounded-lg border px-4 py-3">{{ tooLong }} Tu corte es más largo.</p>
  </div>
</template>
