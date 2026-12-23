import presets from '../config/presets.json';
import type { Size } from './types';

export type Preset = {
  id: string;
  name: string;
  /** Proporción, tal como se muestra. */
  use: string;
  /** Sin tamaño, la proporción es libre. */
  width?: number;
  height?: number;
  limit?: { seconds: number; message: string };
  source?: string;
  verifiedAt?: string;
};

export const PRESETS: readonly Preset[] = presets;

export const presetSize = ({ width, height }: Preset): Size | undefined =>
  width && height ? { width, height } : undefined;
