<script setup lang="ts">
import { computed } from 'vue';
import type { MediaWarning } from './domain/types';
import type { ErrorCode } from './media/errors';
import { useProject } from './stores/project';

const project = useProject();

const errors: Record<ErrorCode, string> = {
  UNSUPPORTED_FILE: 'No se reconoce este archivo.',
  UNSUPPORTED_CODEC: 'Este navegador no puede leer el códec del archivo.',
  NO_H264_ENCODER: 'Este navegador no puede crear video H.264. Prueba con Chrome o Edge.',
  NO_AUDIO_TRACK: 'El archivo no tiene audio.',
  NO_VIDEO_TRACK: 'El archivo no tiene video.',
  INVALID_TRIM: 'El inicio y el fin elegidos no son válidos.',
  TRACK_DISCARDED: 'No se puede convertir una de las pistas del archivo.',
  DISK_FULL: 'No hay espacio suficiente en el disco.',
  CANCELLED: 'Operación cancelada.',
  UNKNOWN: 'Ha ocurrido un error inesperado.',
};

const warnings: Record<MediaWarning, string> = {
  INT32_REDUCED: 'El audio es de 32 bits enteros y se exportará a 24 bits.',
  DSD_CONVERTED: 'El audio es DSD y se ha convertido a PCM; no es una copia exacta.',
  HYBRID_LOSSY: 'Es un WavPack híbrido: se usa su versión con pérdida.',
};

const outputs = computed(() => [
  ...(project.info?.video ? ['mp4'] : []),
  ...(project.info?.audio ? ['flac', 'wv', 'wav', 'mp3', 'm4a'] : []),
]);

function onFile(event: Event) {
  const [file] = (event.target as HTMLInputElement).files ?? [];
  if (file) void project.open(file);
}
</script>

<template>
  <main class="mx-auto flex max-w-xl flex-col gap-6 p-6">
    <header>
      <h1 class="text-2xl font-semibold">media-crop</h1>
      <p>Tus archivos se procesan en este equipo y no se suben a ningún sitio.</p>
    </header>

    <label class="flex flex-col gap-1">
      Archivo de video o audio
      <input
        type="file"
        accept="video/*,audio/*,.mkv,.flac,.wv"
        :disabled="project.status !== 'idle'"
        class="rounded border p-2"
        @change="onFile"
      />
    </label>

    <form v-if="project.info" class="flex flex-col gap-4" @submit.prevent="project.exportFile()">
      <p data-testid="info">
        {{ project.info.container }}, {{ project.info.duration.toFixed(2) }} s<template v-if="project.info.video"
          >, {{ project.info.video.width }}×{{ project.info.video.height }}</template
        >
      </p>
      <p v-for="warning in project.info.warnings" :key="warning">{{ warnings[warning] }}</p>
      <div class="flex flex-wrap gap-4">
        <label class="flex flex-col">
          Inicio (s)
          <input v-model.number="project.start" type="number" min="0" step="any" class="w-32 rounded border p-2" />
        </label>
        <label class="flex flex-col">
          Fin (s)
          <input v-model.number="project.end" type="number" min="0" step="any" class="w-32 rounded border p-2" />
        </label>
        <label class="flex flex-col">
          Formato
          <select v-model="project.output" class="rounded border p-2">
            <option v-for="format in outputs" :key="format" :value="format">
              {{ format === 'mp4' ? 'MP4 vertical 9:16' : format.toUpperCase() }}
            </option>
          </select>
        </label>
      </div>
      <button type="submit" :disabled="!project.canExport" class="rounded border p-2 disabled:opacity-50">
        Exportar
      </button>
    </form>

    <div v-if="project.status !== 'idle'" class="flex items-center gap-4">
      <label class="flex grow flex-col">
        {{ project.status === 'opening' ? 'Abriendo' : 'Exportando' }}
        <progress :value="project.progress" max="1" class="w-full" />
      </label>
      <button type="button" class="rounded border p-2" @click="project.cancel()">Cancelar</button>
    </div>

    <div role="status">
      <a v-if="project.result" :href="project.result.url" :download="project.result.name" class="underline">
        Descargar {{ project.result.name }}
      </a>
    </div>
    <p v-if="project.error" role="alert">
      {{ errors[project.error.code] }}
      <small v-if="project.error.detail !== project.error.code">{{ project.error.detail }}</small>
    </p>
  </main>
</template>
