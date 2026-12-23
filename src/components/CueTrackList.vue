<script setup lang="ts">
import { ChevronDown, Disc3, Download, Play, X } from '@lucide/vue';
import { computed, useTemplateRef, watch } from 'vue';
import { CUE_ENCODINGS, type PlannedTrack } from '../domain/cue';
import { formatTime } from '../domain/time';
import { useCue } from '../stores/cue';
import { useProject } from '../stores/project';

const cue = useCue();
const project = useProject();
const dialog = useTemplateRef<HTMLDialogElement>('dialog');

const all = computed({
  get: () => cue.tracks.every((track) => track.selected),
  set: (value) => cue.tracks.forEach((track) => (track.selected = value)),
});
const some = computed(() => cue.selected.length > 0 && !all.value);
const lossy = computed(() => !project.info?.audio?.lossless);
const length = ({ startSample, endSample }: PlannedTrack) =>
  formatTime((endSample - startSample) / project.info!.audio!.sampleRate, 0);

watch(
  () => cue.conflicts.length,
  (count) => (count ? dialog.value?.showModal() : dialog.value?.close()),
  { flush: 'post' },
);
</script>

<template>
  <section class="card" aria-label="Pistas del CUE">
    <div class="flex items-center justify-between gap-4 border-b py-3 pr-3 pl-6">
      <h2 class="flex items-center gap-2 text-base font-semibold">
        <Disc3 class="size-4" aria-hidden="true" />
        Dividir en pistas
      </h2>
      <button type="button" class="button button-ghost" @click="cue.clear()">
        <X aria-hidden="true" />
        Quitar CUE
      </button>
    </div>

    <div class="flex flex-col gap-6 p-6">
      <p v-if="cue.nameMismatch" class="rounded-lg border px-4 py-3">
        El CUE nombra otro archivo ({{ cue.sheet?.files.map(({ name }) => name).join(', ') }}). Comprueba que las pistas
        coinciden antes de exportar.
      </p>
      <p v-if="cue.sheet?.skipped.length" class="rounded-lg border px-4 py-3">
        Se omiten pistas que no son de audio: {{ cue.sheet.skipped.join(', ') }}.
      </p>
      <p v-if="lossy" class="rounded-lg border px-4 py-3">
        El original tiene compresión con pérdida. Las pistas se vuelven a codificar y pueden perder algo de calidad.
      </p>

      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-[2fr_2fr_1fr_auto]">
        <label class="flex min-w-0 flex-col gap-2">
          <span class="label">Álbum</span>
          <input v-model="cue.album.title" class="field" autocomplete="off" />
        </label>
        <label class="flex min-w-0 flex-col gap-2">
          <span class="label">Artista</span>
          <input v-model="cue.album.performer" class="field" autocomplete="off" />
        </label>
        <label class="flex min-w-0 flex-col gap-2">
          <span class="label">Año</span>
          <input v-model="cue.album.date" class="field" autocomplete="off" />
        </label>
        <label class="flex min-w-0 flex-col gap-2">
          <span class="label">Texto del CUE</span>
          <span class="relative">
            <select
              :value="cue.encoding"
              class="field w-full appearance-none pr-9"
              @change="cue.setEncoding(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="[value, name] in CUE_ENCODINGS" :key="value" :value="value" class="bg-card">
                {{ name }}
              </option>
            </select>
            <ChevronDown
              class="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 opacity-50"
              aria-hidden="true"
            />
          </span>
        </label>
      </div>

      <label v-if="(cue.sheet?.files.length ?? 0) > 1" class="flex flex-col gap-2">
        <span class="label">Archivo del CUE que corresponde a este audio</span>
        <select
          :value="cue.fileIndex"
          class="field max-w-md"
          @change="cue.chooseFile(Number(($event.target as HTMLSelectElement).value))"
        >
          <option :value="-1" disabled class="bg-card">Elige uno</option>
          <option v-for="(file, index) in cue.sheet?.files" :key="index" :value="index" class="bg-card">
            {{ file.name }}
          </option>
        </select>
      </label>

      <div v-if="cue.tracks.length" class="relative overflow-x-auto rounded-lg border">
        <table class="w-full min-w-xl text-left">
          <thead class="text-muted-foreground">
            <tr class="border-b">
              <th class="w-10 py-2 pl-4">
                <input
                  v-model="all"
                  type="checkbox"
                  :indeterminate="some"
                  class="block size-4 accent-primary"
                  aria-label="Todas las pistas"
                />
              </th>
              <th class="w-10 px-2 font-medium">N.º</th>
              <th class="px-2 font-medium">Título</th>
              <th class="px-2 font-medium">Artista</th>
              <th class="px-2 text-right font-medium">Dura</th>
              <th class="w-14"><span class="sr-only">Escuchar</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="track in cue.tracks" :key="track.startSample" class="border-b last:border-0">
              <td class="pl-4">
                <input
                  v-model="track.selected"
                  type="checkbox"
                  class="block size-4 accent-primary"
                  :aria-label="`Exportar la pista ${track.number}`"
                />
              </td>
              <td class="px-2 text-muted-foreground tabular-nums">{{ track.number }}</td>
              <td class="p-1">
                <input
                  v-model="track.title"
                  class="cell"
                  autocomplete="off"
                  :placeholder="`Pista ${track.number}`"
                  :aria-label="`Título de la pista ${track.number}`"
                />
              </td>
              <td class="p-1">
                <input
                  v-model="track.performer"
                  class="cell"
                  autocomplete="off"
                  :placeholder="cue.album.performer"
                  :aria-label="`Artista de la pista ${track.number}`"
                />
              </td>
              <td class="px-2 text-right text-muted-foreground tabular-nums">{{ length(track) }}</td>
              <td class="p-1">
                <button
                  type="button"
                  class="button button-ghost button-icon"
                  :aria-label="`Escuchar la pista ${track.number}`"
                  @click="cue.listen(track)"
                >
                  <Play aria-hidden="true" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="flex flex-wrap items-center justify-end gap-4">
        <p class="text-muted-foreground">En {{ project.output.toUpperCase() }}, el formato elegido arriba</p>
        <button type="button" class="button button-main" :disabled="!cue.canExport" @click="cue.exportTracks()">
          <Download aria-hidden="true" />
          Exportar {{ cue.selected.length }} {{ cue.selected.length === 1 ? 'pista' : 'pistas' }}
        </button>
      </div>
    </div>

    <dialog
      ref="dialog"
      class="card m-auto max-w-md p-6 text-foreground backdrop:bg-black/60"
      aria-labelledby="overwrite-title"
      @cancel.prevent="cue.answer(false)"
    >
      <h3 id="overwrite-title" class="text-base font-semibold">¿Reemplazar archivos?</h3>
      <p class="mt-2 text-muted-foreground">Ya existen en la carpeta y su contenido actual se perderá:</p>
      <ul class="mt-3 max-h-48 overflow-y-auto">
        <li v-for="name in cue.conflicts" :key="name" class="truncate">{{ name }}</li>
      </ul>
      <div class="mt-6 flex justify-end gap-2">
        <button type="button" class="button" @click="cue.answer(false)">Cancelar</button>
        <button type="button" class="button button-main" @click="cue.answer(true)">Reemplazar</button>
      </div>
    </dialog>
  </section>
</template>
