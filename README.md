# media-crop

App web para recortar video y audio. Todo se procesa en tu navegador: los archivos no se suben a ningún servidor.

> **En desarrollo.** El motor de recorte funciona, pero la interfaz es provisional.

## Qué hace hoy

- **Video:** elige inicio y fin, y exporta a MP4 vertical 9:16 (1080×1920, H.264 y AAC) con el encuadre centrado.
- **Audio:** elige inicio y fin, y exporta a FLAC, WV (WavPack), WAV, MP3 o M4A.
- **Sin pérdida:** entre FLAC, WV y WAV se conservan las muestras exactas a 16 y 24 bits.

## Qué falta

- Forma de onda y selección con ratón y teclado.
- División de álbumes en pistas con un archivo `.cue`.
- Apertura de DSD (`.dsf` y `.dff`).
- Marco de recorte movible y más proporciones: 4:5, 1:1, 16:9 y libre.
- Video completo sobre fondo difuminado.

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

## Tecnología

Vue 3, Pinia, TypeScript, Vite y Tailwind CSS. El procesamiento usa [Mediabunny](https://mediabunny.dev) sobre WebCodecs, dentro de un Web Worker, y [WavPack](https://github.com/dbry/WavPack) compilado a WebAssembly.
