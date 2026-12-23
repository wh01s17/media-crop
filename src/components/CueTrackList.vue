<script setup lang="ts">
import { ChevronDown, Disc3, Download, Play, X } from '@lucide/vue';
import { computed, useTemplateRef, watch } from 'vue';
import { CUE_ENCODINGS, type AlbumTrack } from '../domain/cue';
import { formatTime } from '../domain/time';
import { warningMessages } from '../messages';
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
const infos = computed(() => cue.sources.flatMap((source) => source?.info ?? []));
const lossy = computed(() => infos.value.some(({ audio }) => !audio?.lossless));
/** Avisos de los demás audios; los del abierto ya se ven arriba. */
const warnings = computed(() =>
  [...new Set(infos.value.flatMap((info) => info.warnings))].filter((name) => !project.info?.warnings.includes(name)),
);
const severalDsd = computed(() => infos.value.filter(({ dsd }) => dsd).length > 1);
/** Con una pista por archivo, repetir el nombre en cada fila no aporta nada. */
const showFiles = computed(() => cue.isMultiple && !!cue.sheet?.files.some(({ tracks }) => tracks.length > 1));
const isFirstOfFile = (index: number) => cue.tracks[index - 1]?.fileIndex !== cue.tracks[index]?.fileIndex;
const length = ({ fileIndex, startSample, endSample }: AlbumTrack) =>
  formatTime((endSample - startSample) / cue.sources[fileIndex]!.info.audio!.sampleRate, 0);

function onAudio(event: Event, index?: number) {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  input.value = '';
  if (files.length > 0) void cue.addAudio(files, index);
}
const AUDIO_TYPES = 'audio/*,.flac,.wv,.dsf,.dff';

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
      <button type="button" class="button button-ghost" :disabled="project.status !== 'idle'" @click="cue.clear()">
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

      <p v-for="warning in warnings" :key="warning" class="rounded-lg border px-4 py-3">
        {{ warningMessages[warning] }}
      </p>
      <p v-if="severalDsd" class="rounded-lg border px-4 py-3">
        Si algún archivo supera el volumen máximo de PCM, se bajan todas las pistas por igual.
      </p>

      <label v-if="cue.currentIndex === -1 && cue.missing.length" class="flex flex-col gap-2">
        <span class="label">Archivo del CUE que corresponde a «{{ project.file?.name }}»</span>
        <span class="relative max-w-md">
          <select
            class="field w-full appearance-none pr-9"
            @change="cue.chooseFile(Number(($event.target as HTMLSelectElement).value))"
          >
            <option disabled selected class="bg-card">Elige uno</option>
            <option v-for="{ name, index } in cue.missing" :key="index" :value="index" class="bg-card">{{ name }}</option>
          </select>
          <ChevronDown
            class="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 opacity-50"
            aria-hidden="true"
          />
        </span>
      </label>

      <section v-if="cue.missing.length" class="rounded-lg border" aria-label="Audios que faltan">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b py-3 pr-3 pl-4">
          <p>
            {{ cue.missing.length === 1 ? 'Falta 1' : `Faltan ${cue.missing.length}` }} de los
            {{ cue.sheet?.files.length }} audios que nombra el CUE.
          </p>
          <label class="button has-focus-visible:outline-2 has-focus-visible:outline-ring">
            Añadir audios
            <input type="file" multiple :accept="AUDIO_TYPES" class="sr-only" @change="onAudio($event)" />
          </label>
        </div>
        <ul class="relative max-h-60 overflow-y-auto py-1">
          <li v-for="{ name, index } in cue.missing" :key="index" class="flex items-center gap-3 py-1 pr-3 pl-4">
            <span class="grow truncate text-muted-foreground" :title="name">{{ name }}</span>
            <label class="button button-ghost shrink-0 has-focus-visible:outline-2 has-focus-visible:outline-ring">
              Elegir
              <input
                type="file"
                :accept="AUDIO_TYPES"
                class="sr-only"
                :aria-label="`Elegir el audio de ${name}`"
                @change="onAudio($event, index)"
              />
            </label>
          </li>
        </ul>
      </section>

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
            <template v-for="(track, index) in cue.tracks" :key="track.id">
              <tr v-if="showFiles && isFirstOfFile(index)" class="border-b bg-secondary/50">
                <th colspan="6" scope="rowgroup" class="px-4 py-2 font-medium">
                  {{ cue.sources[track.fileIndex]?.file.name }}
                </th>
              </tr>
              <tr class="border-b last:border-0">
                <td class="pl-4">
                  <input
                    v-model="track.selected"
                    type="checkbox"
                    class="block size-4 accent-primary"
                    :aria-label="`Exportar la pista ${track.number}`"
                  />
                </td>
                <td class="px-2 text-muted-foreground tabular-nums">
                  {{ track.disc ? `${track.disc}-${track.number}` : track.number }}
                </td>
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
            </template>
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
