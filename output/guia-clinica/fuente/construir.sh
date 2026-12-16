#!/bin/sh
# Regenera el manual de los módulos clínicos (PDF y Word) desde cero:
# capturas de la app con datos de ejemplo, PDF con Chromium y Word con pandoc.
# Uso: sh output/guia-clinica/fuente/construir.sh   (necesita node, playwright, ImageMagick y pandoc)
set -e
cd "$(dirname "$0")"
RAIZ="$(cd ../../.. && pwd)"
export PLAYWRIGHT_MODULE="$(node -e "console.log(require.resolve('playwright'))")"

mkdir -p img
[ -n "$SIN_CAPTURAS" ] || node capturar.cjs "$RAIZ" "$PWD/img"
node foto-html.cjs flujo.html img/00-flujo.png
{ cat cabecera.html; cat cuerpo.html; printf '\n</main>\n</body>\n</html>\n'; } > guia.html

# Imágenes livianas para que el PDF se pueda mandar por WhatsApp.
rm -rf ligero && mkdir ligero
for f in img/*.jpg; do convert "$f" -resize '1600x>' -strip -quality 80 "ligero/$(basename "$f")"; done
convert img/00-flujo.png -resize '1800x>' -strip ligero/00-flujo.png
sed 's#src="img/#src="ligero/#g' guia.html > guia-ligero.html
node pdf.cjs guia-ligero.html ../Guia-modulos-clinicos-paso-a-paso.pdf

rm -rf refdoc && mkdir refdoc
pandoc -o refdoc/ref.docx --print-default-data-file reference.docx
(cd refdoc && unzip -q ref.docx -d x)
cp hacer_ref.py refdoc/ && python3 refdoc/hacer_ref.py
python3 para_word.py guia-ligero.html guia-word.html
pandoc guia-word.html -f html -t docx --reference-doc refdoc/referencia.docx --resource-path=. -o ../Guia-modulos-clinicos-paso-a-paso.docx
echo "Listo: output/guia-clinica/Guia-modulos-clinicos-paso-a-paso.pdf y .docx"
