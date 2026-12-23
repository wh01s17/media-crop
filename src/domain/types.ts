/** Tramo elegido, en segundos. */
export type Trim = { start: number; end: number };

/** Normalizado de 0 a 1 sobre la imagen ya rotada, tal como se ve. */
export type CropRect = { x: number; y: number; width: number; height: number };

export type Size = { width: number; height: number };

export type AudioFormat = 'flac' | 'wv' | 'wav' | 'mp3' | 'm4a';

/** `float` son 32 bits en coma flotante. */
export type BitDepth = 16 | 24 | 'float';

export type VideoJob = {
  kind: 'video';
  trim: Trim;
  crop: CropRect;
  size: Size;
  videoBitrate: number;
  audioBitrate: number;
};

export type AudioJob = {
  kind: 'audio';
  trim: Trim;
  format: AudioFormat;
  /** Solo para mp3 y m4a. */
  bitrate?: number;
};

export type ExportJob = VideoJob | AudioJob;

export type MediaInfo = {
  /** Contenedor original, por ejemplo `MP4` o `WavPack`. */
  container: string;
  duration: number;
  video?: Size & { codec: string | null; canDecode: boolean };
  audio?: {
    codec: string | null;
    canDecode: boolean;
    sampleRate: number;
    channels: number;
    bitDepth: BitDepth;
    lossless: boolean;
  };
  warnings: MediaWarning[];
};

export type MediaWarning = 'INT32_REDUCED' | 'DSD_CONVERTED' | 'HYBRID_LOSSY';
