import presets from '../config/presets.json';
import type { Size } from './types';

export type Preset = {
  id: string;
  group: string;
  name: string;
  /** Aclaración bajo el nombre. */
  use: string;
  /** Tamaño obligatorio del video exportado. */
  width?: number;
  height?: number;
  /** Solo la proporción: se exporta con los píxeles del recorte. */
  ratio?: Size;
  limit?: { seconds: number; message: string };
  source?: string;
  verifiedAt?: string;
};

export const PRESETS: readonly Preset[] = presets;

export const PRESET_GROUPS = [
  { id: 'social', name: 'Redes sociales' },
  { id: 'classic', name: 'Clásicos' },
];

export const presetSize = ({ width, height }: Preset): Size | undefined =>
  width && height ? { width, height } : undefined;

/** Sin valor, la proporción es libre. */
export const presetRatio = (preset: Preset): Size | undefined => presetSize(preset) ?? preset.ratio;
