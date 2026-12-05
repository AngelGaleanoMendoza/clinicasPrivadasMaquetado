#!/bin/sh
# Regenera el video con motion de la guía de inventario (MP4 1080p, sin audio).
# Necesita node, playwright y ffmpeg. Usa las capturas de ../img (corre antes ../construir.sh).
# Para revisar solo unos capítulos: SOLO=compra,venta CUADROS=/tmp/cuadros sh construir-video.sh
set -e
cd "$(dirname "$0")"
RAIZ="$(cd ../../../.. && pwd)"
export PLAYWRIGHT_MODULE="$(node -e "console.log(require.resolve('playwright'))")"
node video.cjs "$RAIZ" "${SALIDA:-$RAIZ/output/guia-inventario/Video-inventario-paso-a-paso.mp4}"
