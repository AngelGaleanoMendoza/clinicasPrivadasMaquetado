#!/bin/sh
# Regenera el video con motion de la guía de inventario (MP4 1080p, sin audio).
# Necesita node, playwright y ffmpeg. Usa las capturas de ../img (corre antes ../construir.sh).
# Para revisar solo unos capítulos: SOLO=compra,venta CUADROS=/tmp/cuadros sh construir-video.sh
set -e
cd "$(dirname "$0")"
RAIZ="$(cd ../../../.. && pwd)"
export PLAYWRIGHT_MODULE="$(node -e "console.log(require.resolve('playwright'))")"
node video.cjs "$RAIZ" "${SALIDA:-$RAIZ/output/guia-inventario/Video-inventario-paso-a-paso.mp4}"
# Versión liviana (720p) para mandar por WhatsApp.
if [ -z "$SALIDA" ]; then
  ffmpeg -v error -y -i "$RAIZ/output/guia-inventario/Video-inventario-paso-a-paso.mp4" -vf scale=1280:-2 -c:v libx264 -preset slow -crf 25 \
    -pix_fmt yuv420p -movflags +faststart "$RAIZ/output/guia-inventario/Video-inventario-paso-a-paso-720p.mp4"
fi
echo "Listo: output/guia-inventario/Video-inventario-paso-a-paso.mp4 (y -720p.mp4)"
