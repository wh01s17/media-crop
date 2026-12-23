import type { MediaWarning } from './domain/types';
import type { ErrorCode } from './media/errors';

export const errorMessages: Record<ErrorCode, string> = {
  UNSUPPORTED_FILE: 'No se reconoce este archivo. Prueba con otro video o audio.',
  UNSUPPORTED_CODEC: 'Este navegador no puede leer el códec del archivo. Prueba con otro navegador o conviértelo antes.',
  NO_H264_ENCODER: 'Este navegador no puede crear video H.264. Prueba con Chrome o Edge.',
  NO_AUDIO_TRACK: 'El archivo no tiene audio.',
  NO_VIDEO_TRACK: 'El archivo no tiene video.',
  INVALID_TRIM: 'El fin debe ir después del inicio y dentro del archivo.',
  TRACK_DISCARDED: 'No se puede convertir una de las pistas del archivo.',
  INVALID_CUE: 'No se puede leer el archivo CUE.',
  CUE_MISMATCH: 'El CUE no corresponde a este audio.',
  DISK_FULL: 'No hay espacio suficiente en el disco. Libera espacio y vuelve a exportar.',
  FILE_UNREADABLE: 'No se puede acceder al archivo: se ha movido, cambiado o borrado. Vuelve a abrirlo.',
  SAVE_DENIED: 'El navegador no tiene permiso para guardar ahí. Exporta otra vez y elige otra carpeta.',
  OUT_OF_MEMORY: 'No hay memoria suficiente. Cierra otras pestañas o elige un tramo más corto.',
  CODEC_FAILED: 'El navegador ha fallado al convertir el archivo. Puede estar dañado: prueba otro tramo u otro navegador.',
  CANCELLED: 'Operación cancelada.',
  UNKNOWN: 'Algo ha fallado al procesar el archivo.',
};

export const warningMessages: Record<MediaWarning, string> = {
  INT32_REDUCED: 'El audio es de 32 bits enteros y se exportará a 24 bits.',
  DSD_CONVERTED: 'El audio es DSD y se ha convertido a PCM para editarlo. No es una copia exacta del original.',
  HYBRID_LOSSY: 'Es un WavPack híbrido: se usa su versión con pérdida.',
};
