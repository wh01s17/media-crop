<script setup lang="ts">
import { Crop, Maximize, Minus, Plus, RectangleVertical, Scissors } from '@lucide/vue';
import { computed } from 'vue';
import { scaleCrop } from '../domain/crop';
import { cutsEvery } from '../domain/parts';
import { PRESET_GROUPS, PRESETS, presetRatio, type Preset } from '../domain/presets';
import { useParts } from '../stores/parts';
import { useProject } from '../stores/project';

const project = useProject();
const parts = useParts();

const MODES = [
  { fit: false, name: 'Recortar', icon: Crop },
  { fit: true, name: 'Fondo difuminado', icon: RectangleVertical },
];

/** Silueta de la proporción, dentro de un cuadrado de 1 rem. */
function shape(preset: Preset) {
  const { width, height } = presetRatio(preset) ?? { width: 1, height: 1 };
  const side = Math.max(width, height);
  return { width: `${width / side}rem`, height: `${height / side}rem` };
}

const pixels = ({ width, height }: { width: number; height: number }) => `${width}×${height}`;
const tooLong = computed(() => {
  const { limit } = project.preset;
  if (!limit || !project.validTrim) return null;
  const longest = Math.max(...(parts.active ? parts.parts : [project.trim]).map(({ start, end }) => end - start));
  return longest > limit.seconds + 0.05 ? limit.message : null;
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

    <fieldset v-if="presetRatio(project.preset)">
      <legend class="label mb-2">Encuadre</legend>
      <div class="inline-flex gap-1 rounded-lg bg-secondary p-1">
        <label
          v-for="mode in MODES"
          :key="mode.name"
          class="flex cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 font-medium text-muted-foreground transition-colors has-checked:bg-background has-checked:text-foreground has-focus-visible:outline-2 has-focus-visible:outline-ring pointer-coarse:py-2.5"
        >
          <input v-model="project.fit" type="radio" name="mode" class="sr-only" :value="mode.fit" />
          <component :is="mode.icon" class="size-4" aria-hidden="true" />
          {{ mode.name }}
        </label>
      </div>
    </fieldset>

    <div class="flex min-h-9 flex-wrap items-center justify-between gap-3">
      <p class="text-muted-foreground tabular-nums" data-testid="output-size">
        Se exporta a {{ pixels(project.videoOutput!.size) }}<template v-if="project.enlarged"
          >. El {{ project.fitted ? 'video' : 'recorte' }} tiene {{ pixels(project.enlarged) }} y al ampliarlo pierde nitidez</template
        >
      </p>
      <div v-if="!project.fitted" class="flex gap-1">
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

    <div v-if="tooLong" role="note" class="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3">
      <p>{{ tooLong }} {{ parts.active ? 'Alguna parte es más larga.' : 'Tu corte es más largo.' }}</p>
      <button type="button" class="button" @click="parts.setMode(project.preset.id)">
        <Scissors aria-hidden="true" />
        Dividir en {{ cutsEvery(project.trim, project.preset.limit!.seconds).length + 1 }} partes
      </button>
    </div>
  </div>
</template>
