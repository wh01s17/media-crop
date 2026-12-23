<script setup lang="ts">
import { CircleAlert, CircleCheck, Scissors } from '@lucide/vue';
import { droppedFiles } from './components/dropped-files';
import DropZone from './components/DropZone.vue';
import Editor from './components/Editor.vue';
import OverwriteDialog from './components/OverwriteDialog.vue';
import { errorMessages } from './messages';
import { useCue } from './stores/cue';
import { useProject } from './stores/project';

const project = useProject();
const cue = useCue();

/** Con un audio abierto se puede soltar su `.cue` en cualquier parte. */
function onDrop(event: DragEvent) {
  const files = droppedFiles(event);
  if (project.info && files.length > 0) void cue.openFiles(files);
}
</script>

<template>
  <!-- Soltar un archivo fuera de la zona no debe sacar al usuario de la página. -->
  <div class="min-h-dvh" @dragover.prevent @drop.prevent="onDrop">
    <header class="border-b">
      <div class="mx-auto flex h-14 max-w-5xl items-center gap-2 px-4 sm:px-6">
        <Scissors class="size-4" aria-hidden="true" />
        <h1 class="font-semibold">media-crop</h1>
      </div>
    </header>

    <main class="mx-auto flex max-w-5xl flex-col gap-4 px-4 py-8 sm:px-6">
      <Editor v-if="project.info" />
      <DropZone v-else-if="project.status === 'idle'" />

      <div v-if="project.status !== 'idle'" class="card flex items-center gap-4 p-4">
        <label class="flex grow flex-col gap-2">
          <span class="flex justify-between">
            <span class="label">{{ project.status === 'opening' ? 'Abriendo' : 'Exportando'
              }}{{ project.progressTrack ? ` ${project.info?.video ? 'parte' : 'pista'} ${project.progressTrack}` : '' }}</span>
            <span class="text-muted-foreground tabular-nums">{{ Math.round(project.progress * 100) }} %</span>
          </span>
          <progress :value="project.progress" max="1" />
        </label>
        <button type="button" class="button" @click="project.cancel()">Cancelar</button>
      </div>

      <div role="status">
        <div v-if="project.result" class="card flex items-center gap-3 p-4">
          <CircleCheck class="size-4 shrink-0" aria-hidden="true" />
          <a
            v-if="project.result.url"
            :href="project.result.url"
            :download="project.result.name"
            class="font-medium underline underline-offset-4"
            >Descargar {{ project.result.name }}</a
          >
          <template v-else>Guardado como {{ project.result.name }}</template>
        </div>
      </div>
      <div
        v-if="project.error"
        role="alert"
        class="card flex gap-3 border-destructive/50 p-4 text-destructive"
      >
        <CircleAlert class="size-4 shrink-0 translate-y-0.5" aria-hidden="true" />
        <p>
          {{ errorMessages[project.error.code] }}
          <small v-if="project.error.detail !== project.error.code" class="block">{{ project.error.detail }}</small>
        </p>
      </div>
    </main>
    <OverwriteDialog />
  </div>
</template>
