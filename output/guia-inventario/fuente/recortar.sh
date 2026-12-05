#!/bin/sh
# Recortes de las capturas altas para la guía (se corre después de capturar.cjs).
set -e
cd "$(dirname "$0")/img"
r() { convert "$1" -crop "$2" +repage -quality 88 "$1"; }
r 06-compra-nueva.jpg 1520x1640+0+0
r 06b-compra-totales.jpg 1520x800+0+1632
r 06c-buscador-producto.jpg 1520x820+0+690
r 11-movimientos.jpg 1912x1200+0+0
r 17-venta-atrasada.jpg 1520x1190+0+300
r 18-numero-repetido-aviso.jpg 1520x925+0+0
