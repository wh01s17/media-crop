#!/usr/bin/env bash
# Crea los archivos de prueba con ffmpeg. No se suben a git.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p media
cd media

ff() { ffmpeg -nostdin -hide_banner -loglevel error -y "$@"; }

# Ruido con semilla fija: cualquier muestra desplazada o alterada cambia el resultado.
noise=(-f lavfi -i "anoisesrc=d=12:r=44100:a=0.5:seed=1" -f lavfi -i "anoisesrc=d=12:r=44100:a=0.5:seed=2"
  -filter_complex "[0][1]amerge=inputs=2")
ff "${noise[@]}" -c:a pcm_s16le s16.wav
ff "${noise[@]}" -c:a pcm_s24le s24.wav
for depth in 16 24; do
  raw=$([ "$depth" = 24 ] && echo "-bits_per_raw_sample 24" || true)
  # shellcheck disable=SC2086
  ff -i "s$depth.wav" -c:a flac $raw "s$depth.flac"
  # shellcheck disable=SC2086
  ff -i "s$depth.wav" -c:a wavpack $raw "s$depth.wv"
done
# Las dos caras de un disco, cada una en su formato.
ff -i s16.wav -af atrim=end_sample=233733 -c:a flac cara-a.flac
ff -i s16.wav -af atrim=start_sample=233733,asetpts=N/SR/TB -c:a wavpack cara-b.wv
ff -i s16.wav -c:a libmp3lame -b:a 192k audio.mp3

video=(-f lavfi -i "testsrc2=s=1920x1080:r=30:d=6" -f lavfi -i "sine=f=440:r=48000:d=6")
ff "${video[@]}" -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -shortest horizontal.mp4
ff "${video[@]}" -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -shortest video.mkv
ff "${video[@]}" -c:v libx265 -preset ultrafast -x265-params log-level=error -tag:v hvc1 -pix_fmt yuv420p \
  -c:a aac -shortest hevc.mp4
ff -display_rotation 90 -i horizontal.mp4 -c copy rotado.mp4
ff -i horizontal.mp4 -c copy -an sin-audio.mp4
# Tonos distintos en cada pista, para reconocerlas después de mezclar.
ff -f lavfi -i "testsrc2=s=640x360:r=25:d=6" -f lavfi -i "sine=f=440:r=48000:d=6" -f lavfi -i "sine=f=880:r=48000:d=6" \
  -map 0 -map 1 -map 2 -metadata:s:a:0 language=spa -metadata:s:a:1 title=Comentarios \
  -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac dos-audios.mkv
ff -f lavfi -i "sine=f=2000:r=44100:d=4" -c:a flac musica.flac
# Cambia de tono a los 10 s, para saber qué parte suena.
ff -f lavfi -i "sine=f=1000:r=44100:d=10" -f lavfi -i "sine=f=3000:r=44100:d=10" \
  -filter_complex "[0][1]concat=n=2:v=0:a=1" -c:a flac melodia.flac
# Más de un minuto, para el aviso de Stories.
ff -f lavfi -i "testsrc2=s=640x360:r=10:d=65" -f lavfi -i "sine=d=65" -c:a aac -c:v libx264 -preset ultrafast -pix_fmt yuv420p largo.mp4
node ../dsd.mjs
echo "Archivos de prueba en $(pwd)"
