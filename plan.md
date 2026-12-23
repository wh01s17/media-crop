# media-crop: plan del proyecto

App web para recortar video a formatos de redes sociales, recortar audio libremente y dividir álbumes en pistas a partir de un archivo `.cue`. Todo el procesamiento ocurre en el navegador: ningún archivo multimedia sale del equipo del usuario.

Este documento es la fuente de verdad para retomar el trabajo. Léelo completo antes de escribir código.

## 1. Estado actual

| Campo | Valor |
|---|---|
| Última actualización | 2026-12-23 |
| Fase en curso | Fase 6, sin empezar. Fases 0 a 5 completadas |
| Código | Editor de audio completo, con forma de onda, guardado directo, división por CUE y apertura de DSD. Video con marco de recorte o fondo difuminado, formatos de redes y clásicos, mezcla de audios y división en partes |
| Git | Repositorio público en GitHub. Cada commit va seguido de push |
| Comandos | `pnpm dev`, `pnpm fixtures` (una vez, crea los archivos de prueba), `pnpm test`, `pnpm build` |
| Siguiente paso | Primera tarea pendiente de la fase 6 (sección 11) |

**Al terminar una sesión de trabajo**, actualiza esta tabla, marca las casillas de la sección 11 y anota en la sección 13 cualquier decisión nueva.

## 2. Alcance

### Incluido
- Abrir un archivo local de video o audio, con selector o arrastrando.
- **Video:** elegir inicio y fin, y reencuadrar a 9:16, 4:5, 1:1, 16:9, proporciones clásicas o proporción libre.
- **Audio del video:** elegir entre sus pistas, añadir archivos externos, ajustar volumen y entrada, y exportar mezclado o en pistas separadas.
- **División de un video en partes:** por la duración máxima de una red o con cortes libres.
- **Dos modos de encuadre:** *recortar* (marco que se mueve sobre la imagen) y *ajustar* (video completo con fondo difuminado).
- **Audio:** elegir inicio y fin libremente sobre la forma de onda.
- **División por CUE:** separar un audio (FLAC, WAV, WV, MP3, M4A, DSF o DFF) en pistas según un archivo `.cue`, con nombres y etiquetas. El CUE puede nombrar **uno o varios audios**.
- **Formatos de audio obligatorios, para abrir y para exportar:** FLAC, WV (WavPack) y WAV. También MP3 y M4A (AAC).
- **DSD, solo para abrir:** `.dsf` y `.dff`. Se convierten a PCM y se exportan a cualquiera de los formatos anteriores.
- Exportar video a MP4 (H.264 y AAC).
- Progreso, cancelación y avisos de duración según la red.

### Fuera de alcance
- App de escritorio. Se evaluó y se descartó por ahora.
- Cuentas de usuario, historial en la nube o publicación directa en redes.
- Varias pistas de video, unir clips, textos, filtros, subtítulos o transiciones.
- Procesamiento por lotes de archivos sin relación entre sí. Los audios de un mismo CUE sí se abren y exportan juntos.
- CUE incrustado dentro de un FLAC o WV, y copiar carátulas a las pistas. Son buenas ampliaciones futuras.
- Guardar en DSF. Cortar de DSF a DSF copiando los datos originales es una posible ampliación; convertir PCM a DSD no se contempla.
- DFF comprimido con DST e imágenes ISO de SACD.
- Archivos de corrección `.wvc` de WavPack híbrido. El `.wv` se abre igual, con la calidad con pérdida que contiene.

### Supuestos sin confirmar por el usuario
- Uso personal, con opción de publicarla más adelante.
- Videos de origen variado: móvil (incluido HEVC de iPhone), OBS y cámara.
- Interfaz en español.

## 3. Restricciones obligatorias

1. **Sin backend.** Nada de Vercel Functions, API propia ni base de datos. Vercel solo sirve archivos estáticos.
2. **Los archivos no salen del equipo.** Ninguna petición de red puede contener datos, nombre o metadatos del archivo. Tampoco en analítica o registro de errores.
3. **Nunca cargar un archivo completo en memoria.** Prohibido usar `file.arrayBuffer()`, `FileReader` o `decodeAudioData()` sobre el archivo de entrada. La lectura se hace con `BlobSource` o, para WV y DSD, con `file.slice()` por bloques.
4. **Salida en memoria solo si se estima menor de 100 MB.** Por encima, se escribe a disco por partes (sección 7).
5. **El procesamiento va en un Web Worker.** El hilo principal solo se ocupa de la interfaz.
6. **Comprobar capacidades, no navegadores.** Se pregunta si el códec está disponible; no se lee el `userAgent`.
7. **No cambiar de formato en silencio.** Si no se puede codificar H.264, se explica al usuario. No se entrega un WebM en su lugar.
8. **Los límites de duración avisan, no bloquean.** Cambian a menudo y las fuentes no coinciden.
9. **No usar ffmpeg.wasm.** Se descartó por rendimiento, memoria y licencia GPL de su núcleo.
10. **Ningún archivo de código puede pasar de 1000 líneas.** Cuenta el total de líneas, con comentarios y líneas en blanco, e incluye pruebas, estilos, scripts y configuración. Solo quedan fuera los Markdown, los archivos generados, como `pnpm-lock.yaml`, y los skills de agentes (`.agents`, `.claude`, `.codex`, `.kiro`). Si un archivo se acerca al límite, se divide por responsabilidad; no se compacta el código para que quepa.
11. **Sin pérdida significa sin pérdida.** Entre FLAC, WV y WAV se conservan frecuencia de muestreo, canales y profundidad de bits. Si algo no se puede conservar, se avisa antes de exportar. Abrir DSD siempre implica una conversión: la interfaz debe decirlo y nunca presentarlo como copia exacta.

## 4. Stack

Versiones comprobadas en npm el 2026-12-23. Instala la última estable compatible y confía en el lockfile.

| Uso | Tecnología | Versión | Licencia |
|---|---|---|---|
| Interfaz | Vue (Composition API, `<script setup>`) | 3.5.48 | MIT |
| Estado | Pinia | 4.1.1 | MIT |
| Compilación | Vite | 8.4.5 | MIT |
| Lenguaje | TypeScript en modo `strict` | 6.x; `vue-tsc` aún no admite la 7 | Apache-2.0 |
| Estilos | Tailwind CSS | última estable | MIT |
| Multimedia | mediabunny | 1.66.8 | MPL-2.0 |
| Codificador AAC | @mediabunny/aac-encoder | 1.66.8 | MPL-2.0 |
| Codificador MP3 | @mediabunny/mp3-encoder | 1.66.8 | MPL-2.0 |
| Codificador FLAC | @mediabunny/flac-encoder | 1.66.8 | MPL-2.0 |
| Decodificador WV | @audio/decode-wavpack | 2.0.0 | BSD-3-Clause |
| Codificador WV | @audio/encode-wavpack | 1.0.2 | BSD-3-Clause |
| Conversión de DSD | Propia (`media/dsd.ts`, `dsd-filter.ts`, `dsd-pool.ts`) | n/a | n/a |
| ZIP por partes | client-zip | 2.6.0 | MIT |
| Forma de onda | `canvas` propio (`Waveform.vue`) | n/a | n/a |
| Estética | Tokens y formas de shadcn/ui en `style.css`, tema oscuro, sin instalar sus componentes | n/a | n/a |
| Letra | @fontsource-variable/geist | 5.3.1 | OFL-1.1 |
| Iconos | @lucide/vue | 1.94.0 | ISC |
| Pruebas unitarias | Vitest | última estable | MIT |
| Pruebas de extremo a extremo | Playwright | última estable | Apache-2.0 |
| Paquetes | pnpm | 12.x | MIT |
| Hosting | Vercel, sitio estático | n/a | n/a |

- Los cuatro paquetes de Mediabunny deben tener siempre la misma versión.
- Los paquetes `@audio/*` son recientes y poco probados. Fijar su versión exacta, sin `^`, y usarlos solo desde `media/wavpack.ts` para poder sustituirlos. Alternativa para WV: compilar libwavpack a WebAssembly.
- El analizador de CUE es propio (`domain/cue.ts`). El formato es sencillo y `cue-parser` no se actualiza desde 2020.
- No se usa `vue-router` (hay una sola pantalla) ni Nuxt (no hace falta servidor).
- Los codificadores de audio y el decodificador WV se cargan con `import()` solo cuando se necesitan.

## 5. Navegadores

| Navegador | Nivel | Notas |
|---|---|---|
| Chrome, Edge y similares en escritorio | Principal | Permite guardar directo a disco |
| Safari 26 o posterior | Secundario | WebCodecs con audio desde la versión 26; sin `showSaveFilePicker` |
| Firefox en escritorio | Secundario | WebCodecs desde la 130; sin AAC nativo ni `showSaveFilePicker` |
| Chrome en Android | Secundario | Rendimiento según el equipo |
| Firefox en Android | No compatible | No tiene WebCodecs |

- En Linux ningún navegador de escritorio codifica AAC de forma nativa, por eso se incluye la extensión.
- HEVC falla en muchos equipos que no son Apple. Debe detectarse al abrir el archivo, no al exportar.

## 6. Arquitectura

```
Hilo principal                               Web Worker
┌─────────────────────────────┐              ┌──────────────────────────┐
│ Componentes Vue             │              │ worker.ts                │
│   │                         │   mensajes   │   ├─ probe   (analizar)  │
│ Pinia ── domain/ (puro)     │◄────────────►│   ├─ peaks   (onda)      │
│   │                         │   tipados    │   └─ export  (exportar)  │
│ media/client.ts             │              │        │                 │
└─────────────────────────────┘              │   Mediabunny ► WebCodecs │
   <video>/<audio> con URL de objeto         └──────────────────────────┘
```

- `domain/` son funciones puras, sin Vue ni Mediabunny. Ahí vive toda la geometría y se prueba con Vitest.
- `media/` es la única carpeta que importa Mediabunny y los paquetes `@audio/*`.
- El `File` se envía al worker con `postMessage`; se pasa una referencia, no se copia el contenido.

```
src/
  main.ts, App.vue
  messages.ts     textos de errores y avisos
  components/     DropZone, Editor, MediaPreview, TimeField, Waveform, CueTrackList,
                  CropOverlay, PresetPicker
  stores/         project.ts (archivo, corte y exportación), player.ts, cue.ts
  domain/         types.ts, crop.ts, trim.ts, estimate.ts, time.ts, view.ts,
                  cue.ts, filename.ts, presets.ts
  config/         presets.json
  media/
    client.ts        API para la interfaz; crea el worker
    protocol.ts      tipos de los mensajes
    worker.ts        recibe y reparte los mensajes
    errors.ts        códigos de error
    open.ts          analiza el archivo; convierte WV y DSD con ayuda de temp-wav.ts
    export-audio.ts  corta en muestras exactas
    export-video.ts  recorta y codifica con Conversion
    audio-writer.ts  escribe muestras en cualquier formato de audio
    encoders.ts      carga las extensiones que hagan falta
    target.ts        destinos: memoria, OPFS o archivo del usuario
    wavpack.ts       único archivo que usa los paquetes de WavPack
    peaks.ts         calcula la forma de onda por partes
    split.ts         divide en pistas, a una carpeta o a un ZIP
    library.ts       audios abiertos del álbum, convertidos una sola vez
    temp-wav.ts      escribe el WAV temporal y mide el pico
    dsd.ts           lee DSF y DFF y los convierte por tramos
    dsd-filter.ts    filtros de DSD a PCM
    dsd-pool.ts      reparte los tramos entre varios dsd-worker.ts
scripts/check-lines.mjs
tests/
  unit/, e2e/
  fixtures/       generar.sh crea los archivos con ffmpeg; no se suben a git
vercel.json       cabeceras; `vite preview` y las pruebas usan las mismas
```

### Tipos principales

```ts
type Trim = { start: number; end: number };              // segundos

// Normalizado de 0 a 1 sobre la imagen ya rotada, tal como se ve
type CropRect = { x: number; y: number; width: number; height: number };

type VideoJob = {
  kind: 'video';
  trim: Trim;
  crop?: CropRect;                                       // sin valor, video entero sobre fondo difuminado
  size: { width: number; height: number };               // siempre pares
  videoBitrate: number;
  audioBitrate: number;                                  // de cada pista
  mix?: { lanes: MixLane[]; separate: boolean };          // sin valor, el audio original
};

type AudioJob = {
  kind: 'audio';
  trim: Trim;
  format: 'flac' | 'wv' | 'wav' | 'mp3' | 'm4a';
  bitrate?: number;                                      // solo mp3 y m4a
};

type CueTrack = {
  number: number;
  title?: string;
  performer?: string;
  isrc?: string;
  start: number;                                         // INDEX 01, en cuadros CUE (75 por segundo)
  pregap?: number;                                       // INDEX 00, en cuadros CUE
};

type SplitJob = {
  kind: 'split';
  format: AudioJob['format'];
  bitrate?: number;
  folder: string;
  parts: { file: File; key: number; sampleRate: number; tracks: SplitTrack[] }[];  // una por audio
};

type SplitTrack = {
  startSample: number;                                 // incluido
  endSample: number;                                   // excluido
  fileName: string;
  tags: { title?: string; artist?: string; album?: string; albumArtist?: string;
            trackNumber: number; tracksTotal: number; genre?: string; date?: string };
};
```

### Mensajes con el worker

| Interfaz → worker | Worker → interfaz |
|---|---|
| `open { file, key, sampleRate?, keep? }` | `done { info, preview }`; con WV o DSD, antes `progress { ratio }` |
| `inspect { file, sampleRate? }` | `done { info }`, sin cambiar el audio abierto |
| `prepare { file, key, sampleRate? }` | `done`; deja un audio del álbum listo |
| `release` | `done`; cierra todos los audios menos el del editor |
| `peaks` | `peaks { chunk }` por partes |
| `export { file, job, destination }` | `progress { ratio }`, `done { result }` |
| `split { job, directory? }` | `progress { ratio, track }`, `done { result }` |
| `cancel { id }` | `cancelled { id }` |
| | `error { id, code, detail }` |

Cada petición lleva un `id`. Los errores usan códigos (`UNSUPPORTED_CODEC`, `NO_H264_ENCODER`, `DISK_FULL`, `INVALID_CUE`, `CUE_MISMATCH`, `UNKNOWN`...) y la interfaz los traduce a texto.

## 7. Comportamiento técnico

### Abrir
1. `new Input({ formats: ALL_FORMATS, source: new BlobSource(file) })`.
2. Leer duración, dimensiones visibles, rotación y códecs.
3. Llamar a `track.canDecode()`. Si es falso, avisar de inmediato e indicar el códec.

### Formatos de audio

| Formato | Abrir | Exportar |
|---|---|---|
| WAV | Mediabunny | Mediabunny |
| FLAC | Mediabunny, si el navegador lo decodifica | Mediabunny con `@mediabunny/flac-encoder` |
| WV | Convertir antes a un WAV temporal | `@audio/encode-wavpack` |
| DSF, DFF | Convertir antes a un WAV temporal | No |
| MP3 | Mediabunny | Mediabunny con `@mediabunny/mp3-encoder` |
| M4A | Mediabunny | Mediabunny, con `@mediabunny/aac-encoder` si hace falta |

**Abrir WV.** Mediabunny no conoce este formato y no se puede contar con que `<audio>` lo reproduzca. Por eso se convierte al abrirlo:
1. Reconocerlo por sus primeros 4 bytes (`wvpk`), no por la extensión.
2. Leer con `file.slice()` por bloques, decodificar con `decoder()` y escribir un WAV temporal en OPFS. No usar `decode()`, que necesita el archivo completo. **`decoder()` tampoco libera lo ya leído** y agota su memoria hacia los 30 MB: `wavpack.ts` lo renueva cada 8 MB, siempre entre bloques completos, y limita las muestras por entrega.
3. Ese WAV pasa a ser la fuente de la vista previa, la forma de onda y la exportación. El resto de la app no distingue que era WV.
4. Borrarlo al cambiar de archivo y al iniciar la app.

- El WAV temporal ocupa bastante más que el original: una hora en estéreo son unos 635 MB a 16 bits y 44,1 kHz, y unos 2 GB a 24 bits y 96 kHz. Comprobar antes el espacio y mostrar el progreso.
- Si puede superar 4 GB, crear el WAV con `large: true` (RF64).
- El decodificador entrega muestras `Float32` y no informa de la profundidad de bits. Leerla de la cabecera del primer bloque. `Float32` conserva exactos hasta 24 bits; con enteros de 32 bits hay que avisar de la pérdida.

**Exportar WV.** Pasar las muestras del tramo elegido a `encode()` por bloques, escribir cada resultado en el destino y terminar con `flush()`. Indicar siempre `bitDepth`, porque por defecto usa 16.

**Abrir DSD.** Mismo recorrido que WV, con `media/temp-wav.ts` y estas diferencias:
- **Reconocerlo** por sus primeros 4 bytes: `DSD ` en DSF y `FRM8` en DFF. Si el DFF usa DST, mostrar `UNSUPPORTED_CODEC` con una explicación.
- **Convertir** por tramos independientes de 1 MB en hasta 4 workers. Cada tramo lee también 4 KB por canal a cada lado, así que el resultado es idéntico al de una sola pasada. La salida está centrada: no hay retardo que compensar.
- **Relleno:** el final del último bloque de un DSF y lo que queda fuera del archivo se tratan como silencio DSD (`0x69`), nunca como ceros, que suenan como un clic.
- **Frecuencia de salida:** la de DSD dividida entre 16, 32 o 64, hasta 192 kHz. Usar 88,2 kHz (96 kHz si la base es 48 kHz) o, si no es posible, la más baja disponible. Permitir elegir otra.
- **WAV temporal en 32 bits flotantes (`pcm-f32`).** DSD puede superar en hasta 6 dB el máximo de PCM; en un WAV de enteros se recortaría la señal.
- **Volumen:** medir el pico durante la conversión. Si supera el máximo, al exportar bajar el volumen lo justo e informar de cuánto. En una división por CUE se aplica el mismo ajuste a todas las pistas.
- **Exportación por defecto:** FLAC a 24 bits. Para MP3 y M4A, remuestrear a 44,1 o 48 kHz.
- **Espacio:** una hora en estéreo a 88,2 kHz ocupa unos 2,5 GB de WAV temporal, además del original.
- Un `.wv` también puede contener DSD. Su decodificador lo entrega ya como PCM de 24 bits, y debe mostrarse el mismo aviso de conversión.

**Exportar en FLAC, WV y WAV.** Ofrecer por defecto el mismo formato que el original.

### Dividir por CUE

**Abrir.** El navegador no puede buscar por su cuenta el audio que nombra el CUE, así que el usuario elige o arrastra ambos archivos. Si solo hay un `.cue`, se piden los audios indicando los nombres que aparecen en `FILE`.

**Leer el texto.** Muchos CUE no están en UTF-8. Orden: BOM si existe, UTF-8 estricto y, si falla, Windows-1252. Ofrecer un selector con otras codificaciones (Shift_JIS, Windows-1251, GBK...) que actualice los títulos al momento.

**Interpretar.**
- Se usan `FILE`, `TRACK`, `INDEX`, `TITLE`, `PERFORMER`, `ISRC`, `REM GENRE`, `REM DATE` y `REM DISCNUMBER`. Lo desconocido se ignora sin fallar.
- Los tiempos son `MM:SS:FF`, con **75 cuadros por segundo**, y los minutos pueden pasar de 99.
- Muestra de inicio: `cuadros × frecuencia / 75`, redondeada. Es exacta a 44,1, 48, 88,2, 96 y 192 kHz.
- `PREGAP` y `POSTGAP` describen silencio que no está en el archivo: se ignoran.
- Las pistas que no sean `AUDIO` se omiten con un aviso.

**Límites de cada pista.** Va de su `INDEX 01` al `INDEX 01` de la siguiente; la última llega al final del audio. Así, la pausa previa a una pista (`INDEX 00`) queda al final de la anterior.
- Si hay audio antes del `INDEX 01` de la primera pista, mostrarlo como "pista 00" opcional. Marcarlo por defecto solo si dura 2 s o más.

**Validar.**
- Inicios en orden creciente y dentro de la duración del audio. Si no, `CUE_MISMATCH`, explicando qué pista falla.
- Si el nombre en `FILE` no coincide con el audio, avisar sin bloquear. Es habitual que el CUE diga `.wav` y el audio sea `.flac`.

**Varios `.cue`.** Se unen en un solo álbum, en orden de nombre (`pt.1` antes que `pt.2`).
- Si `FILE` no coincide con ningún audio, vale que el `.cue` se llame igual que el audio.
- Numeración: si todos llevan un `REM DISCNUMBER` distinto, se conserva por disco (`1-01`, `2-01`). Si no y los números se repiten, se numeran seguidas.
- Título del álbum: la parte común, sin «Disc 1», «pt.2» y similares.
- Se ignoran carátulas, textos y carpetas que vengan en la selección.

**Varios `FILE`.**
- Los audios se eligen a la vez que el CUE o después, y se reparten por nombre sin extensión. Los que falten se listan y se pueden asignar a mano. Se puede exportar aunque falten algunos.
- El editor muestra un solo audio. De los demás se lee primero la cabecera (`inspect`) y después se preparan en segundo plano (`prepare`).
- **Cada audio se convierte una sola vez.** `media/library.ts` conserva los audios abiertos del álbum y los comparte entre la vista previa y la exportación. Se cierran al quitar el CUE o abrir otro álbum. Cambiar de uno a otro (`project.swap`) no desmonta el editor ni pierde los títulos.
- Un `FILE` repetido con el mismo nombre se trata como uno solo.
- Al exportar, el worker abre todos los audios antes de cortar. Así, si hay DSD, todas las pistas llevan el mismo ajuste de volumen. Las pistas temporales se borran al terminar o cancelar.
- Cada pista conserva la frecuencia y la profundidad de bits de su propio audio. No se unen tramos de audios distintos en una pista: lo que haya antes de la primera pista de un archivo se ofrece como pista opcional.

**Interfaz.** Lista de pistas con casilla, título y artista editables, duración y botón para escuchar. Las divisiones se muestran sobre la forma de onda.

**Cortar.**
- Una sola lectura de principio a fin, cambiando de archivo de salida en cada límite. No lanzar una `Conversion` por pista.
- Los cortes se calculan en **muestras enteras**, nunca en segundos. Unir todas las pistas de FLAC, WV o WAV debe dar exactamente el original, sin huecos ni solapes.
- Si el original es MP3 o M4A, avisar de que las pistas se recodifican y pierden algo de calidad.
- El formato de salida por defecto es el del original, salvo con DSD, que es FLAC a 24 bits.

**Nombres.** `01 - Título.ext`, dentro de una carpeta `Artista - Álbum`. Sin título, `01 - Pista 01.ext`. Limpiar los caracteres no válidos en Windows, los nombres reservados, los puntos y espacios finales y los duplicados.

**Etiquetas.** Título, artista, álbum, artista del álbum, número y total de pistas, género y fecha. En Mediabunny con `output.setMetadataTags()` antes de `start()`; en WV con la opción `meta` del codificador.

### Vista previa
- `<video>` o `<audio>` con `URL.createObjectURL(file)`, que lee del disco a medida que reproduce. Liberar la URL al cambiar de archivo.
- El marco de recorte se dibuja encima en HTML. No se procesa video durante la edición.
- Si Mediabunny puede decodificar el archivo pero `<video>` no (posible con MKV), usar `CanvasSink` para mostrar fotogramas sueltos.

### Forma de onda
- Decodificar por bloques en el worker, reducir a picos (mínimo y máximo por tramo) y descartar las muestras.
- Enviar los picos por partes, para dibujar mientras se analiza. No usar `decodeAudioData()`: una hora de audio estéreo a 48 kHz ocupa cerca de 1,4 GB descomprimida.
- `AudioBuffer` no existe en los workers, así que hay que usar muestras (`AudioSampleSink`), no `AudioBufferSink`.

### Exportar video
Se usa `Conversion` de Mediabunny:

```ts
const conversion = await Conversion.init({
  input,
  output,
  tracks: 'primary',
  trim: { start, end },
  video: { crop, width, height, fit: 'cover', codec: 'avc', quality: new Quality({ bitrate }) },
  audio: { codec: 'aac', quality: new Quality({ bitrate: 128e3 }) },
  tags: {},
});
```

- `crop` va en píxeles sobre la imagen ya rotada; se aplica después de rotar y antes de redimensionar. Coincide con `CropRect` multiplicado por `getDisplayWidth()` y `getDisplayHeight()`.
- **Modo ajustar:** `job.crop` va vacío y `video.process` dibuja en un `OffscreenCanvas`, con `processedWidth` y `processedHeight`. El dibujo está en `src/media/blurred-fit.ts` y lo comparten la exportación y la vista previa (`FitPreview.vue`). Difumina reduciendo y ampliando por pasos; no usa `ctx.filter`, cuyo soporte en Safari es dudoso. Las reducciones tienen tamaño fijo: si dependieran del lienzo, la vista previa saldría más borrosa que el resultado. En los formatos sin tamaño fijo, `fitSize` elige el lienzo; en libre no se ofrece.
- **Metadatos:** `tags: {}` evita copiar los metadatos descriptivos del original. Solo se aplica a video; las pistas de un CUE sí llevan etiquetas.
- **Antes de ejecutar:** revisar `conversion.isValid` y `discardedTracks`. Si se descarta el audio o el video sin que el usuario lo pidiera, avisar.
- **Fin real:** la exportación termina cuando se resuelve `execute()`, no cuando el progreso llega a 1.
- **Cancelar:** `conversion.cancel()`; `execute()` lanzará `ConversionCanceledError`, que no es un fallo.
- **Bitrate por defecto:** 8 Mbps de video y 128 kbps de audio en 1080p, unos 60 MB por minuto.
- **Tamaño:** se exporta siempre al tamaño del formato elegido. Si el recorte tiene menos píxeles, se avisa de la pérdida de nitidez.

### Dividir un video en partes
- Las duraciones están en `src/config/part-lengths.json`, con su fuente oficial. Es una elección aparte del formato de imagen: se puede exportar en 1:1 y dividir cada 90 s.
- El modo libre guarda los cortes en segundos del video (`src/stores/parts.ts`). Se crean cada N segundos o en el cabezal, y se mueven en la línea de tiempo. Al pasar de una red a libre se conservan los cortes.
- `partJob` (`src/domain/parts.ts`) adapta el trabajo de video a cada parte, incluida la posición de los audios añadidos. `export-parts.ts` los exporta de uno en uno.
- Guardar varios archivos, en carpeta o en ZIP, es común con las pistas de un CUE: `src/media/save-many.ts` y `src/stores/folder.ts`.

### Audio del video y mezcla
- La lista de audios está en `src/stores/mix.ts`. Contiene las pistas del propio video (al abrir solo está activa la principal) y los archivos añadidos, con volumen de 0 a 100 %, segundo **del video** en que entran (`at`) y parte del audio que suena (`from` a `to`). `toMixLane` lo pasa a segundos del corte al exportar.
- Edición gráfica en `AudioLane.vue`: cada audio añadido es un bloque con su onda, alineado con la onda principal. Se arrastra para moverlo, por los extremos para recortarlo, y en «Parte que suena» para elegir otro fragmento. Se pega al corte, al cabezal y a los extremos del video. Las operaciones son funciones puras de `src/domain/mix.ts`.
- El zoom y la parte visible son comunes a todas las ondas: `src/stores/timeline.ts`. El dibujo está en `src/components/draw-wave.ts`.
- La onda de una pista secundaria del video solo se calcula si se activa, porque obliga a leer todo el archivo.
- Si no se cambia nada, `job.mix` va vacío y el audio original sigue el camino normal, que puede copiarlo sin recodificar.
- Con mezcla, la conversión de Mediabunny es `composable` y solo escribe la imagen; `src/media/mix.ts` escribe el audio en bloques de 0,1 s, en estéreo a 48 kHz y AAC. Nunca se decodifica una pista entera en memoria.
- `src/media/resample.ts` convierte cada pista a 48 kHz con un filtro sinc propio, válido entre bloques. La suma de varias pistas pasa por `softClip` para no saturar.
- En pistas separadas, la primera se marca como predeterminada. Las redes sociales suelen usar solo esa.
- Vista previa: un `<audio>` por archivo añadido, sincronizado con el video (`LanePlayer.vue`). El navegador solo reproduce la pista principal del video; las demás se avisan como no audibles.
- Un audio más corto que el corte no se repite: termina y queda silencio.

### Codificadores
Antes de exportar, comprobar si el navegador puede codificar AAC. Si no puede, cargar y registrar `@mediabunny/aac-encoder`. MP3 y FLAC necesitan siempre su extensión. H.264 no tiene alternativa: si falta, mostrar `NO_H264_ENCODER` y recomendar Chrome o Edge.

Las extensiones de Mediabunny pueden crear su propio worker desde una URL `blob:` (la de FLAC lo documenta). Por eso la CSP de la sección 9 incluye `worker-src blob:`.

### Destino del archivo

Tamaño estimado en bytes: `duración × (bitrate de video + bitrate de audio) / 8`. Para WAV: `duración × frecuencia × canales × bits / 8`. Para FLAC y WV, usar el valor de WAV como máximo.

| Situación | Destino |
|---|---|
| Existe `showSaveFilePicker` | `StreamTarget` directo al archivo elegido |
| No existe y se estima menos de 100 MB | `BufferTarget` y enlace de descarga |
| No existe y se estima 100 MB o más | `StreamTarget` a OPFS, luego descarga y borrado |

**Varias pistas (división por CUE):**

| Situación | Destino |
|---|---|
| Existe `showDirectoryPicker` | Cada pista directa a la carpeta elegida |
| No existe | Pistas temporales en OPFS, un ZIP creado con `client-zip` también en OPFS, y descarga |

- Antes de escribir en una carpeta, comprobar si los archivos ya existen y pedir confirmación. Nunca sobrescribir en silencio.
- Las pistas no se pueden enviar directas al ZIP, porque WAV y FLAC corrigen su cabecera al terminar. Se crea una, se añade al ZIP, se borra y se sigue con la siguiente.
- Al cancelar, conservar en la carpeta las pistas terminadas y borrar la incompleta.

**Reglas comunes:**
- `showSaveFilePicker()` y `showDirectoryPicker()` exigen un clic del usuario: llamarlos al principio del manejador, antes de cualquier `await`.
- Al cancelar o fallar, abortar la escritura para no dejar un archivo incompleto.
- Con OPFS, `ensureSpace` comprueba antes el espacio.
- Cada pestaña guarda sus temporales en `temp/<sesión>` y retiene un Web Lock con ese nombre. Al iniciar se borran solo las carpetas sin bloqueo, para no quitar los de otra pestaña abierta. El último resultado se conserva hasta el siguiente, para poder descargarlo.

## 8. Formatos de salida

Viven en `src/config/presets.json`, nunca escritos dentro de los componentes.

| Id | Uso | Proporción | Tamaño | Aviso de duración |
|---|---|---|---|---|
| `story` | Instagram Stories | 9:16 | 1080×1920 | 60 s |
| `reel` | Instagram Reels | 9:16 | 1080×1920 | 180 s |
| `tiktok` | TikTok | 9:16 | 1080×1920 | 3600 s |
| `short` | YouTube Shorts | 9:16 | 1080×1920 | 180 s |
| `feed` | Publicación vertical | 4:5 | 1080×1350 | ninguno |
| `square` | Publicación cuadrada | 1:1 | 1080×1080 | ninguno |
| `landscape` | YouTube, horizontal | 16:9 | 1920×1080 | ninguno |
| `wide`, `tv`, `photo`, `cinema`, `scope`, `ultrawide`, `portrait43`, `portrait32` | Clásicos | 16:9, 4:3, 3:2, 1.85:1, 2.39:1, 21:9, 3:4 y 2:3 | tamaño del recorte, redondeado a par | ninguno |
| `free` | Libre | libre | tamaño del recorte, redondeado a par | ninguno |

Los avisos salen de la ayuda oficial de cada red, consultada el 2026-12-23. Cada entrada con límite guarda `source` y `verifiedAt`. Matices:
- **Stories:** los videos más largos se dividen en clips de 60 s, no se rechazan.
- **Reels:** admiten hasta 20 minutos, pero Instagram no recomienda a público nuevo los de más de 3. El aviso es por esto último.

**Marco de recorte** (`CropOverlay.vue`, geometría en `domain/crop.ts`):
- Al elegir formato se coloca el mayor marco centrado. Se mueve y se redimensiona arrastrando, con flechas, tocando fuera del marco o con los botones de ampliar, reducir y centrar.
- Los formatos se muestran en dos grupos: redes sociales, con tamaño fijo, y clásicos, que solo fijan la proporción (`ratio`) y nunca amplían la imagen.
- En libre empieza en la imagen completa y se exporta sin reescalar, en píxeles pares.
- El bitrate es proporcional a los píxeles: 8 Mbps a 1080×1920, entre 1 y 40.

## 9. Despliegue en Vercel

- Proyecto de Vite: comando `pnpm build`, carpeta `dist`.
- HTTPS es obligatorio para WebCodecs y para guardar archivos. Vercel ya lo incluye y `localhost` también sirve.
- El plan [Hobby](https://vercel.com/docs/plans/hobby) está pensado para uso personal no comercial. Revisar sus condiciones si la app se publica o genera ingresos.
- Conectar la cuenta de Vercel y crear el repositorio remoto son **acciones del usuario**. No desplegar ni publicar sin pedirlo.

Cabecera `Content-Security-Policy` inicial en `vercel.json`, para limitar a dónde puede conectarse la página:

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:;
media-src 'self' blob:; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline';
connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'
```

Si algún codificador WASM falla con ella, ampliar solo la directiva necesaria y anotar el motivo. No añadir las cabeceras COOP y COEP salvo que una dependencia necesite `SharedArrayBuffer`.

## 10. Pruebas

- **Vitest:** geometría del recorte (bordes, rotación, tamaños pares), validación de inicio y fin, estimación de tamaño y formatos.
- **Playwright:** abrir, recortar, exportar y validar el archivo resultante con `ffprobe`: dimensiones, códecs y duración con tolerancia de 0,1 s.
- **Audio sin pérdida:** convertir entre FLAC, WV y WAV a 16 y 24 bits, y comparar con ffmpeg que las muestras del tramo sean idénticas (`-f md5` sobre el PCM).
- **DSD:** comparar la conversión con la de ffmpeg (nivel, duración y alineación), probar una señal que supere el máximo de PCM y comprobar el error con DST.
- **CUE, análisis (Vitest):** UTF-8 con y sin BOM, Windows-1252, Shift_JIS, saltos de línea CRLF, `INDEX 00`, pista 00 oculta, más de 99 minutos, títulos vacíos o repetidos, varios `FILE`, pistas de datos y tiempos fuera del audio.
- **CUE, división (Playwright):** unir las pistas exportadas y comprobar que el PCM es idéntico al original, en FLAC, WV y WAV. Revisar las etiquetas con `ffprobe`.
- **Privacidad:** una prueba que falle si se envía cualquier petición con cuerpo durante el flujo completo.
- **Tamaño de archivos:** `pnpm check:lines` comprueba el límite de 1000 líneas de la restricción 10.
- **WV largos (Vitest):** más de 80 MB y una hora de silencio, para no repetir el fallo de memoria. Los archivos reales del usuario pasan de 160 MB.
- **Audio de una hora:** `playwright.largo.config.ts`, a mano (instrucciones en `tests/e2e/largo.manual.ts`).
- **Usar `channel: 'chrome'` en Playwright.** El Chromium que trae incluido no tiene H.264 ni AAC y daría fallos falsos.
- **Archivos de prueba:** H.264 horizontal, H.264 con rotación de móvil, HEVC, MKV, video sin audio, MP3, WAV largo, y FLAC, WV y WAV a 16 y 24 bits. El ffmpeg instalado genera todos, incluido WV. DSF y DFF son la excepción: ffmpeg los lee, pero no los crea. Hace falta un script propio que genere un tono corto en DSD, además de una prueba manual con archivos reales. Los de más de 4 GB se prueban a mano.

Equipo de desarrollo comprobado el 2026-12-23: Arch Linux con Node 26.15, pnpm 12.25, ffmpeg 9.1, Chrome 159, Chromium 159 y Firefox 162.

## 11. Fases

Cada fase termina cuando se cumplen todos sus criterios.

### Fase 0: base y validaciones
- [x] Inicializar git y el proyecto con Vue, TypeScript, Tailwind, Vitest y Playwright.
- [x] Script `pnpm check:lines`, que falla si un archivo de código pasa de 1000 líneas, incluido en `pnpm test`.
- [x] Script `tests/fixtures/generar.sh`.
- [x] Prototipo mínimo en un worker: abrir un MP4, recortarlo a 1080×1920 y exportarlo.
- [x] Prototipo de audio: abrir un WV, recortarlo y exportarlo a WV, FLAC y WAV.
- [x] Resolver las dudas de la sección 12 y anotar el resultado ahí mismo.

**Criterio:** el MP4 exportado en Chrome sobre Linux tiene H.264 y AAC, mide 1080×1920 y se reproduce con sonido. Los tres audios exportados desde WV conservan las muestras exactas.

### Fase 1: audio
- [x] Abrir WAV, FLAC, WV, MP3 y M4A, analizarlos y mostrar la forma de onda.
- [x] Conversión de WV a WAV temporal en OPFS, con progreso y limpieza.
- [x] Selección de inicio y fin con ratón, teclado y campos numéricos.
- [x] Reproducir solo la selección.
- [x] Exportar a FLAC, WV, WAV, MP3 y M4A, con progreso y cancelación.

**Criterio:** recortar un audio de una hora sin que la pestaña se congele y con la duración correcta en los cinco formatos. FLAC, WV y WAV pasan la prueba de audio sin pérdida.

### Fase 2: dividir por CUE
- [x] Analizador de CUE con sus pruebas, incluida la codificación del texto.
- [x] Abrir el audio y el `.cue` juntos o por separado, con validación.
- [x] Lista de pistas editable y divisiones sobre la forma de onda.
- [x] División en una sola lectura, con etiquetas y nombres seguros.
- [x] Salida a carpeta y a ZIP, con progreso por pista y cancelación.

**Criterio:** dividir un álbum en FLAC, WAV y WV, y que las pistas unidas sean idénticas al original.

**Ampliación:**
- [x] CUE con varios audios: abrirlos juntos, añadir los que falten y exportar todas las pistas a la vez.
- [x] Varios CUE de un mismo álbum, cada uno con su audio.

### Fase 3: abrir DSD
- [x] Resolver la duda 10 de la sección 12.
- [x] Script que genera archivos DSF y DFF de prueba.
- [x] Abrir DSF y DFF mediante el WAV temporal, con progreso y comprobación de espacio.
- [x] Medición de pico, ajuste de volumen y aviso de conversión.
- [x] Recortar, exportar y dividir por CUE a partir de un DSD.

**Criterio:** un DSF de una hora se convierte sin que la memoria crezca con su tamaño, y el FLAC exportado coincide en duración y nivel con el de ffmpeg.

**Comprobado:** nivel frente a ffmpeg, duración y posición de los cortes con tonos DSD64 generados, y apertura de 10 minutos de DSD64 (423 MB). **Falta a mano:** archivos reales, DSD128 o superior y una hora completa midiendo la memoria.

### Fase 4: video, modo recortar
- [x] Reproductor con marco de recorte movible y redimensionable.
- [x] Formatos de la sección 8, incluido el libre.
- [x] Inicio y fin, avisos de duración y de baja resolución.
- [x] Exportar a MP4.

**Criterio:** lo exportado coincide con el marco mostrado, también en videos de móvil con rotación.

### Fase 5: modo ajustar y archivos grandes
- [x] Modo ajustar con fondo difuminado, con vista previa equivalente al resultado.
- [x] Los tres destinos de la sección 7, incluida la limpieza de OPFS (comparte código con la de WV).
- [x] Mensajes claros para cada código de error.

**Criterio:** sacar un clip de 60 s de un archivo de más de 4 GB sin que la memoria crezca con el tamaño del archivo, en Chrome y en Firefox (si este codifica H.264).

**Resultado (2026-12-23):** clip de 60 s con fondo difuminado de un video de 4,7 GB y 100 Mbps. Pico de memoria de todo el navegador: Chrome, 1185 MB (1205 MB con un video de 1 GB); Firefox, 1436 MB. Se abre en unos 0,2 s. Después se optimizó el difuminado: 5 s de video pasaron de 15,5 a 4,8 s, frente a 3,6 s recortando.

### Fase 6: publicación
- [ ] `vercel.json` con las cabeceras, probado en un despliegue de vista previa.
- [ ] Uso completo con teclado, foco visible y etiquetas accesibles.
- [ ] Diseño adaptado a móvil.
- [ ] Página o sección con las licencias de terceros.

**Criterio:** todas las pruebas pasan contra la URL de vista previa.

## 12. Dudas por validar

Todas se resuelven en la fase 0, salvo la 10, que corresponde al inicio de la fase 3.

| # | Duda | Por qué importa | Resultado |
|---|---|---|---|
| 1 | ¿Se puede recortar desde un punto intermedio sin recodificar? | La documentación se contradice: una nota dice que cambiar `start` obliga a recodificar y otra sección describe la opción `copy` para cualquier tramo. | **Sí**, con `copy: { mode: 'forced' }`: 2,7 s pedidos dieron 2,73 s en 40 ms. Se puede ofrecer un "corte rápido" cuando no cambie el encuadre; no está implementado. |
| 2 | ¿Funciona `@mediabunny/aac-encoder` dentro del worker y con la CSP de la sección 9? | Es imprescindible en Linux y Firefox | **Sí**, probado en Chrome con las cabeceras de `vercel.json`, igual que FLAC, MP3 y WV. |
| 3 | ¿Qué navegadores instalados codifican H.264 a 1080×1920? | Decide el soporte real de Firefox | **Chrome 159, Chromium 159 y Firefox 162** sobre Linux. Ninguno decodifica HEVC en este equipo. |
| 4 | ¿Cuánto tarda exportar 60 s a 1080×1920? | Define si hace falta avisar del tiempo | Chrome: 0,7 s por segundo de video (unos 42 s). Firefox: 1,7 (unos 100 s). Medido con 5 s de 1920×1080 a 30 fps, sin audio. |
| 5 | ¿Cómo se ve un video HDR de iPhone al exportarlo? | Los colores pueden salir lavados | Pendiente: hace falta un video real, y este equipo no abre HEVC en el navegador. |
| 6 | ¿El WV exportado indica bien su duración? | El codificador escribe por partes y puede no conocer el total al crear la primera cabecera. Si falla, corregir el total de muestras del primer bloque al terminar. | **Sí**, escribiendo el total de muestras en el primer bloque (`audio-writer.ts`). |
| 7 | ¿Se conservan los 24 bits al exportar a FLAC y WAV con Mediabunny? | Es la restricción 11; `sampleFormat` solo ofrece `u8`, `s16`, `s32` y `f32` | **Sí**. Hay que entregar las muestras en `s16` o `s32`: FLAC elige 16 o 24 bits según ese formato. Comprobado muestra a muestra. |
| 8 | ¿Chrome, Firefox y Safari decodifican FLAC con WebCodecs? | Si alguno no puede, hará falta un decodificador en WebAssembly | **Chrome y Firefox sí**. Safari, sin probar. |
| 9 | ¿Se puede cortar en una muestra exacta con `AudioSampleSink` y `AudioSampleSource`? | De ello depende que las pistas de un CUE encajen sin huecos ni solapes | **Sí**, con `AudioSample.trim()`. Comprobado en `tests/e2e/export.spec.ts`. |
| 10 | ¿Reproducen los navegadores un WAV `pcm-f32` a 88,2 kHz, también en RF64 de más de 4 GB? ¿Hay que compensar un retardo del decodificador? | Afecta a la vista previa de DSD y a la posición exacta de los cortes | Resuelta: `pcm-f32` a 88,2 kHz se reproduce en Chrome y Firefox; **RF64 no se reproduce en Firefox**. El filtro propio no tiene retardo. |

La documentación consultada es la de la rama principal de Mediabunny. Si algo no coincide, mandan los tipos de la versión instalada en `node_modules/mediabunny`.

## 13. Registro de decisiones

| Fecha | Decisión | Motivo |
|---|---|---|
| 2026-12-23 | Solo versión web | Elección del usuario, tras comparar con Electron y Tauri |
| 2026-12-23 | Vue en lugar de React | Propuesta del usuario; las librerías multimedia no dependen del framework |
| 2026-12-23 | Procesar en el cliente, sin backend | Privacidad, coste y ausencia de límites de subida |
| 2026-12-23 | Mediabunny en lugar de ffmpeg.wasm | Usa los códecs del navegador, lee por partes y evita la GPL |
| 2026-12-23 | Vercel como hosting | Elección del usuario |
| 2026-12-23 | FLAC, WV y WAV obligatorios, para abrir y exportar | Requisito del usuario; "soporte" se interpretó en ambos sentidos |
| 2026-12-23 | Convertir WV a un WAV temporal al abrirlo | Evita un segundo camino de código para vista previa, onda y exportación |
| 2026-12-23 | Dividir audio en pistas con un `.cue` | Requisito del usuario |
| 2026-12-23 | Un CUE puede usar varios audios | Requisito del usuario; muchos álbumes tienen un archivo por cara o por pista |
| 2026-12-23 | La pausa entre pistas queda al final de la anterior | Hace que cada pista empiece donde debe y no pierde audio |
| 2026-12-23 | Conversión de DSD propia en vez de `@audio/decode-dsd` | El paquete convertía a unas 7 veces el tiempo real, unos 10 minutos por hora de audio. La propia, en paralelo, abre 10 minutos de DSD64 en unos 20 s |
| 2026-12-23 | Abrir DSF y DFF, sin exportar a DSD | Aprobado por el usuario; reutiliza el WAV temporal de WV |
| 2026-12-23 | Interfaz oscura con la estética de shadcn/ui | Instrucción del usuario |
| 2026-12-23 | Onda en `canvas` propio en lugar de wavesurfer.js | Se dibuja mientras se analiza y los tiradores funcionan con teclado |
| 2026-12-23 | Licencia MIT | Aprobada por el usuario |
| 2026-12-23 | Repositorio público y push tras cada commit | Instrucción del usuario |
| 2026-12-23 | Máximo de 1000 líneas por archivo de código, salvo Markdown | Regla del usuario |
| 2026-12-23 | Formatos clásicos junto a los de redes, sin tamaño fijo | Petición del usuario; así no se amplía la imagen |
| 2026-12-23 | Audio externo y varias pistas en el video, mezcladas o separadas | Petición del usuario |
| 2026-12-23 | Los audios añadidos se editan en la línea de tiempo, con onda y arrastre | Petición del usuario; los campos numéricos quedan para ajustar con precisión |
| 2026-12-23 | Dividir un video según la duración de cada red o con cortes libres | Petición del usuario: 4:30 debe dar 5 historias |
| 2026-12-23 | Temporales por pestaña, protegidos con Web Locks | Abrir un archivo borraba los de otra pestaña abierta |

## 14. Referencias

- Mediabunny: [leer](https://mediabunny.dev/guide/reading-media-files), [escribir](https://mediabunny.dev/guide/writing-media-files), [convertir](https://mediabunny.dev/guide/converting-media-files)
- Mediabunny: [formatos y códecs](https://mediabunny.dev/guide/supported-formats-and-codecs), [codificador FLAC](https://mediabunny.dev/guide/extensions/flac-encoder)
- WavPack: [decodificador](https://www.npmjs.com/package/@audio/decode-wavpack), [codificador](https://www.npmjs.com/package/@audio/encode-wavpack), [librería original](https://github.com/dbry/WavPack)
- [Selección de códecs en WebCodecs (MDN)](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API/Codec_selection)
- [Compatibilidad de WebCodecs](https://caniuse.com/webcodecs)
- [Formato CUE](https://www.gnu.org/s/ccd2cue/manual/html_node/INDEX-_0028CUE-Command_0029.html), [client-zip](https://www.npmjs.com/package/client-zip)
- [Compatibilidad de `showDirectoryPicker`](https://caniuse.com/mdn-api_window_showdirectorypicker)
- [Compatibilidad de `showSaveFilePicker`](https://caniuse.com/mdn-api_window_showsavefilepicker)
- [Duración de las Stories (Kapwing)](https://www.kapwing.com/resources/how-to-post-60-second-instagram-story/)
