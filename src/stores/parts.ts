import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { addCutNear, cutsEvery, moveCut, PART_LENGTHS, partFileNames, splitAt } from '../domain/parts';
import type { AudioMix } from '../domain/types';
import { mediaClient } from '../media/client';
import { useFolder } from './folder';
import { useProject } from './project';

/** División del video en varios archivos, por la duración de una red o con cortes libres. */
export const useParts = defineStore('parts', () => {
  const project = useProject();
  const folder = useFolder();
  /** `none`, `free` o el `id` de una duración. */
  const mode = ref('none');
  /** Cortes del modo libre, en segundos del video y en orden. */
  const freeCuts = ref<number[]>([]);
  const every = ref(60);

  const available = computed(() => !!project.info?.video && project.output === 'mp4');
  const length = computed(() => PART_LENGTHS.find(({ id }) => id === mode.value)?.seconds);
  const parts = computed(() => {
    if (!available.value || !project.validTrim || mode.value === 'none') return [];
    const cuts = length.value ? cutsEvery(project.trim, length.value) : freeCuts.value;
    return splitAt(project.trim, cuts);
  });
  const active = computed(() => parts.value.length > 1);
  const isFree = computed(() => available.value && mode.value === 'free');
  /** Los cortes dentro del tramo; los que quedan fuera se conservan por si se amplía. */
  const cuts = computed(() => parts.value.slice(1).map(({ start }) => start));

  watch(
    () => project.previewUrl,
    () => {
      mode.value = 'none';
      freeCuts.value = [];
      every.value = 60;
    },
    { flush: 'sync' },
  );

  /** Al pasar a libre se retocan los cortes que ya se veían; si no hay, empieza con uno en el medio. */
  function setMode(next: string) {
    const current = cuts.value;
    mode.value = next;
    if (next !== 'free') return;
    if (current.length > 0) freeCuts.value = current;
    else if (cuts.value.length === 0) freeCuts.value = addCutNear([], project.start, project.trim);
  }

  function divideEvery(seconds: number) {
    every.value = Math.max(1, seconds);
    freeCuts.value = cutsEvery(project.trim, every.value);
  }
  const add = (time: number) => (freeCuts.value = addCutNear(cuts.value, time, project.trim));
  const move = (index: number, time: number) => (freeCuts.value = moveCut(cuts.value, index, time, project.trim));
  const remove = (index: number) => (freeCuts.value = cuts.value.filter((_, i) => i !== index));

  async function exportParts(mix?: AudioMix) {
    const video = project.createJob(mix);
    if (!project.canExport || !active.value || video.kind !== 'video') return;
    const trims = parts.value;
    const names = partFileNames(project.file!.name, trims.length);
    const directory = await folder.choose(names.folder, names.files);
    if (directory === null) return;
    const job = {
      kind: 'parts' as const,
      video,
      folder: names.folder,
      parts: trims.map((trim, i) => ({ trim, fileName: names.files[i]! })),
    };
    await project.run('exporting', async (signal) => {
      const { blob } = await mediaClient.split(job, directory, { onProgress: project.onProgress, signal });
      project.result = blob
        ? { name: `${names.folder}.zip`, url: URL.createObjectURL(blob) }
        : { name: `${trims.length} videos en la carpeta ${names.folder}` };
    });
  }

  return { mode, every, parts, cuts, active, isFree, available, setMode, divideEvery, add, move, remove, exportParts };
});
