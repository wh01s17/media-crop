import { defineStore } from 'pinia';
import { ref } from 'vue';
import { useProject } from './project';

type DirectoryPicker = (options: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;

/** Carpeta donde se guardan varios archivos a la vez. */
export const useFolder = defineStore('folder', () => {
  const project = useProject();
  /** Archivos que se reemplazarían, mientras se pregunta. */
  const conflicts = ref<string[]>([]);
  let resolveAnswer: ((overwrite: boolean) => void) | undefined;
  const answer = (overwrite: boolean) => resolveAnswer?.(overwrite);

  /**
   * Pide la carpeta y crea dentro la del trabajo. Devuelve `null` si la persona lo cancela y
   * `undefined` si el navegador no permite elegir carpetas. Debe llamarse antes que cualquier
   * otro `await`: exige un clic reciente.
   */
  async function choose(name: string, fileNames: string[]): Promise<FileSystemDirectoryHandle | null | undefined> {
    const picker = (window as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
    if (!picker) return undefined;
    try {
      const root = await picker({ mode: 'readwrite' });
      const folder = await root.getDirectoryHandle(name, { create: true });
      const wanted = new Set(fileNames);
      const existing: string[] = [];
      for await (const file of folder.keys()) if (wanted.has(file)) existing.push(file);
      return existing.length === 0 || (await confirmOverwrite(existing.sort())) ? folder : null;
    } catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) project.fail(cause);
      return null;
    }
  }

  async function confirmOverwrite(names: string[]) {
    conflicts.value = names;
    const overwrite = await new Promise<boolean>((resolve) => (resolveAnswer = resolve));
    conflicts.value = [];
    return overwrite;
  }

  return { conflicts, answer, choose };
});
