#!/bin/sh
# Regenera el video con motion de los módulos clínicos (MP4 1080p y 720p, sin audio).
# Necesita node, playwright y ffmpeg. Usa las capturas de ../img (corre antes ../construir.sh).
# Para revisar solo unos capítulos: SOLO=paciente,consulta CUADROS=/tmp/cuadros SALIDA=/tmp/v.mp4 sh construir-video.sh
set -e
cd "$(dirname "$0")"
RAIZ="$(cd ../../../.. && pwd)"
export PLAYWRIGHT_MODULE="$(node -e "console.log(require.resolve('playwright'))")"
cat _inicio.txt _motor.txt _capitulos.txt _fin.txt > video.cjs
node video.cjs "$RAIZ" "${SALIDA:-$RAIZ/output/guia-clinica/Video-modulos-clinicos.mp4}"
if [ -z "$SALIDA" ]; then
  ffmpeg -v error -y -i "$RAIZ/output/guia-clinica/Video-modulos-clinicos.mp4" -vf scale=1280:-2 -c:v libx264 -preset slow -crf 25 \
    -pix_fmt yuv420p -movflags +faststart "$RAIZ/output/guia-clinica/Video-modulos-clinicos-720p.mp4"
fi
echo "Listo: output/guia-clinica/Video-modulos-clinicos.mp4 (y -720p.mp4)"
