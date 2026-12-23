<script setup lang="ts">
import { useTemplateRef, watch } from 'vue';
import { useFolder } from '../stores/folder';

const folder = useFolder();
const dialog = useTemplateRef<HTMLDialogElement>('dialog');

watch(
  () => folder.conflicts.length,
  (count) => (count ? dialog.value?.showModal() : dialog.value?.close()),
  { flush: 'post' },
);
</script>

<template>
  <dialog
    ref="dialog"
    class="card m-auto max-w-md p-6 text-foreground backdrop:bg-black/60"
    aria-labelledby="overwrite-title"
    @cancel.prevent="folder.answer(false)"
  >
    <h3 id="overwrite-title" class="text-base font-semibold">¿Reemplazar archivos?</h3>
    <p class="mt-2 text-muted-foreground">Ya existen en la carpeta y su contenido actual se perderá:</p>
    <ul class="mt-3 max-h-48 overflow-y-auto">
      <li v-for="name in folder.conflicts" :key="name" class="truncate">{{ name }}</li>
    </ul>
    <div class="mt-6 flex justify-end gap-2">
      <button type="button" class="button" @click="folder.answer(false)">Cancelar</button>
      <button type="button" class="button button-main" @click="folder.answer(true)">Reemplazar</button>
    </div>
  </dialog>
</template>
