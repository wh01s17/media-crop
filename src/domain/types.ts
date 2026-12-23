/** Tramo elegido, en segundos. */
export type Trim = { start: number; end: number };

/** Normalizado de 0 a 1 sobre la imagen ya rotada, tal como se ve. */
export type CropRect = { x: number; y: number; width: number; height: number };

export type Size = { width: number; height: number };

export type AudioFormat = 'flac' | 'wv' | 'wav' | 'mp3' | 'm4a';

/** `float` son 32 bits en coma flotante. */
export type BitDepth = 16 | 24 | 'float';

/** Un audio del video exportado. */
export type MixLane = {
  /** Sin archivo, una pista del propio video. */
  file?: File;
  /** Identifica el archivo ante el worker. */
  key?: number;
  /** Número de pista del video, desde 1. */
  track: number;
  volume: number;
  /** Segundo del corte en que entra. Solo en archivos, igual que `from` y `to`. */
  at: number;
  from: number;
  to: number;
  name: string;
  language?: string;
};

export type AudioMix = {
  /** Vacío, el video sale sin sonido. */
  lanes: MixLane[];
  /** Una pista por audio, en vez de todo mezclado en una. */
  separate: boolean;
};

export type VideoJob = {
  kind: 'video';
  trim: Trim;
  /** Sin recorte, el video entero sobre fondo difuminado. */
  crop?: CropRect;
  size: Size;
  videoBitrate: number;
  /** De cada pista. */
  audioBitrate: number;
  /** Sin valor, el audio principal del original tal cual. */
  mix?: AudioMix;
};

/** Varios trozos seguidos de un video, cada uno en su archivo. */
export type PartsJob = {
  kind: 'parts';
  video: VideoJob;
  folder: string;
  parts: { trim: Trim; fileName: string }[];
};

export type AudioJob = {
  kind: 'audio';
  trim: Trim;
  format: AudioFormat;
  /** Solo para mp3 y m4a. */
  bitrate?: number;
};

export type ExportJob = VideoJob | AudioJob;

export type TrackTags = {
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  genre?: string;
  /** Año o fecha ISO, tal como viene en el CUE. */
  date?: string;
  disc?: number;
  trackNumber: number;
  tracksTotal: number;
};

export type SplitTrack = {
  /** Incluido. */
  startSample: number;
  /** Excluido. */
  endSample: number;
  fileName: string;
  tags: TrackTags;
};

/** Pistas de un mismo audio, ordenadas y sin solapes. */
export type SplitPart = {
  file: File;
  /** Identifica el archivo ante el worker. */
  key: number;
  /** Frecuencia con la que se calcularon los límites; en DSD, también la de conversión. */
  sampleRate: number;
  tracks: SplitTrack[];
};

/** Divide en pistas uno o varios audios de un mismo álbum. */
export type SplitJob = {
  kind: 'split';
  format: AudioFormat;
  bitrate?: number;
  /** Carpeta dentro del ZIP. */
  folder: string;
  parts: SplitPart[];
};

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
    /** Volumen al exportar; menor que 1 si el original supera el máximo de PCM. */
    gain: number;
  };
  /** Pistas de audio de un video; `number` empieza en 1. */
  audioTracks?: { number: number; name: string; language: string; primary: boolean; canDecode: boolean }[];
  /** Solo si el original es DSD. */
  dsd?: { rate: number; outputRates: number[] };
  warnings: MediaWarning[];
};

export type MediaWarning = 'INT32_REDUCED' | 'DSD_CONVERTED' | 'HYBRID_LOSSY';
