# media-crop

App web para recortar video y audio. Todo se procesa en tu navegador: los archivos no se suben a ningún servidor.

> **En desarrollo.** El editor está completo; falta publicarlo.

## Qué hace hoy

- **Video:** mueve un marco sobre la imagen y exporta a MP4 (H.264 y AAC) con el tamaño de Stories, Reels, TikTok, Shorts, 4:5, 1:1 o 16:9, en proporciones clásicas (4:3, 3:2, 2.39:1, 21:9...) o libre. También puedes ver el video entero sobre un fondo difuminado. Avisa si el corte supera la duración de cada red.
- **División en partes:** separa un video largo según lo que admite cada red (Stories, estado de WhatsApp, X, Reels, Shorts o TikTok) o con cortes libres en la línea de tiempo. Uno de 4:30 da 5 historias.
- **Audio del video:** añade música u otros audios, elige qué pistas del original suenan, y ajusta el volumen. Cada audio añadido tiene su onda en la línea de tiempo: arrástralo para moverlo, recórtalo por los extremos y elige qué parte suena. Se exportan mezclados o en pistas separadas.
- **Audio:** elige inicio y fin sobre la forma de onda, escucha el corte y exporta a FLAC, WV (WavPack), WAV, MP3 o M4A.
- **División por CUE:** separa un álbum en pistas con su `.cue`, con nombres y etiquetas. Si el álbum tiene varios audios o varios `.cue`, elígelos o arrástralos todos a la vez. Las guarda en una carpeta o en un ZIP.
- **DSD:** abre `.dsf` y `.dff`, los convierte a PCM y los exporta a cualquiera de esos formatos. No admite DFF con compresión DST.
- **Guardado directo:** en Chrome y Edge se escribe en el archivo que elijas; en los demás se descarga.
- **Sin pérdida:** entre FLAC, WV y WAV se conservan las muestras exactas a 16 y 24 bits.

## Qué falta

- Publicación en Vercel, revisión de accesibilidad y licencias de terceros.

El detalle de cada fase está en [plan.md](plan.md).

## Navegadores

| Navegador | Estado |
|---|---|
| Chrome en escritorio | Probado |
| Firefox en escritorio | Códecs comprobados; exporta video más lento |
| Edge y Safari 26 o posterior | Deberían funcionar; sin probar |
| Firefox en Android | No compatible |

Los videos HEVC, habituales en iPhone, solo se abren si el navegador y el equipo admiten ese códec.

## Desarrollo

Necesitas Node.js y pnpm. Para las pruebas, también ffmpeg (con ffprobe) y Google Chrome.

```sh
pnpm install
pnpm dev
```

| Comando | Uso |
|---|---|
| `pnpm build` | Comprueba los tipos y genera `dist/` |
| `pnpm preview` | Sirve `dist/` con las cabeceras de producción |
| `pnpm fixtures` | Crea los archivos de prueba; ejecútalo una vez antes de `pnpm test` |
| `pnpm test` | Límite de líneas, pruebas unitarias y pruebas en Chrome |

Antes de contribuir, lee las restricciones de [plan.md](plan.md). Las principales: sin backend, sin cargar archivos enteros en memoria y ningún archivo de código de más de 1000 líneas.

## Teclado

| Tecla | Acción |
|---|---|
| Espacio | Reproducir el corte o pausar |
| I, O | Marcar inicio o fin en el cabezal |
| Flechas | Mover el cabezal; con Mayús, de segundo en segundo |

## Tecnología

Vue 3, Pinia, TypeScript, Vite y Tailwind CSS. El procesamiento usa [Mediabunny](https://mediabunny.dev) sobre WebCodecs, dentro de un Web Worker, y [WavPack](https://github.com/dbry/WavPack) compilado a WebAssembly.

## Licencia

[MIT](LICENSE). Las dependencias conservan sus propias licencias.
