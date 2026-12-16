"""Arma el reference.docx de la guía: fuentes, colores, avisos, botones, tablas, página carta y pie con número."""
import re, shutil, zipfile, os, sys

base = os.path.dirname(os.path.abspath(__file__))
x = os.path.join(base, 'x')
salida = os.path.join(base, 'referencia.docx')

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
estilos = open(os.path.join(x, 'word/styles.xml'), encoding='utf-8').read()

# Fuente y tamaño base, idioma español.
estilos = re.sub(r'<w:rPrDefault>.*?</w:rPrDefault>', '''<w:rPrDefault><w:rPr>
  <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri" />
  <w:color w:val="0F172A" /><w:sz w:val="21" /><w:szCs w:val="21" /><w:lang w:val="es-NI" w:eastAsia="es-NI" w:bidi="ar-SA" />
</w:rPr></w:rPrDefault>''', estilos, flags=re.S)
estilos = re.sub(r'<w:pPrDefault>.*?</w:pPrDefault>',
  '<w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="264" w:lineRule="auto" /></w:pPr></w:pPrDefault>', estilos, flags=re.S)

def quitar(sid):
    global estilos
    estilos = re.sub(r'<w:style [^>]*w:styleId="%s".*?</w:style>' % sid, '', estilos, flags=re.S)

nuevos = []
def parrafo(sid, nombre, ppr, rpr, basado='Normal', siguiente='BodyText', extra=''):
    quitar(sid)
    nuevos.append(f'''<w:style w:type="paragraph" w:customStyle="1" w:styleId="{sid}"><w:name w:val="{nombre}" />
<w:basedOn w:val="{basado}" /><w:next w:val="{siguiente}" />{extra}<w:qFormat /><w:pPr>{ppr}</w:pPr><w:rPr>{rpr}</w:rPr></w:style>''')

def caracter(sid, nombre, rpr):
    quitar(sid)
    nuevos.append(f'''<w:style w:type="character" w:customStyle="1" w:styleId="{sid}"><w:name w:val="{nombre}" />
<w:basedOn w:val="DefaultParagraphFont" /><w:qFormat /><w:rPr>{rpr}</w:rPr></w:style>''')

parrafo('BodyText', 'Body Text', '<w:spacing w:before="0" w:after="120" />', '')
parrafo('FirstParagraph', 'First Paragraph', '<w:spacing w:before="0" w:after="120" />', '', basado='BodyText')
parrafo('Compact', 'Compact', '<w:spacing w:before="20" w:after="40" />', '', basado='BodyText')
parrafo('Title', 'Title', '<w:spacing w:before="240" w:after="160" />',
        '<w:b /><w:color w:val="0F172A" /><w:sz w:val="64" /><w:szCs w:val="64" />')
parrafo('Subtitle', 'Subtitle', '<w:spacing w:before="0" w:after="480" />',
        '<w:color w:val="475569" /><w:sz w:val="30" /><w:szCs w:val="30" />')
parrafo('Heading1', 'heading 1', '<w:pageBreakBefore /><w:keepNext /><w:keepLines /><w:pBdr><w:bottom w:val="single" w:sz="12" w:space="6" w:color="2563EB" /></w:pBdr><w:spacing w:before="0" w:after="240" /><w:outlineLvl w:val="0" />',
        '<w:b /><w:color w:val="1E3A8A" /><w:sz w:val="40" /><w:szCs w:val="40" />')
parrafo('Heading2', 'heading 2', '<w:keepNext /><w:keepLines /><w:spacing w:before="320" w:after="120" /><w:outlineLvl w:val="1" />',
        '<w:b /><w:color w:val="2563EB" /><w:sz w:val="28" /><w:szCs w:val="28" />')
parrafo('Heading3', 'heading 3', '<w:keepNext /><w:keepLines /><w:spacing w:before="220" w:after="80" /><w:outlineLvl w:val="2" />',
        '<w:b /><w:color w:val="0F172A" /><w:sz w:val="23" /><w:szCs w:val="23" />')
parrafo('ImageCaption', 'Image Caption', '<w:jc w:val="center" /><w:spacing w:before="40" w:after="240" />',
        '<w:i /><w:color w:val="64748B" /><w:sz w:val="17" /><w:szCs w:val="17" />', basado='BodyText')
parrafo('CaptionedFigure', 'Captioned Figure', '<w:keepNext /><w:jc w:val="center" /><w:spacing w:before="120" w:after="0" />', '', basado='BodyText')
parrafo('Figure', 'Figure', '<w:jc w:val="center" /><w:spacing w:before="120" w:after="120" />', '', basado='BodyText')

def aviso(sid, nombre, borde, fondo):
    parrafo(sid, nombre,
      f'<w:keepLines /><w:pBdr><w:left w:val="single" w:sz="24" w:space="8" w:color="{borde}" /></w:pBdr>'
      f'<w:shd w:val="clear" w:color="auto" w:fill="{fondo}" /><w:spacing w:before="60" w:after="60" /><w:ind w:left="200" w:right="120" />',
      '<w:sz w:val="20" /><w:szCs w:val="20" />', basado='BodyText')
aviso('AvisoNota', 'AvisoNota', '2563EB', 'EFF6FF')
aviso('AvisoImportante', 'AvisoImportante', 'D97706', 'FFFBEB')
aviso('AvisoAlerta', 'AvisoAlerta', 'DC2626', 'FEF2F2')
aviso('AvisoSistema', 'AvisoSistema', '059669', 'ECFDF5')
aviso('BlockText', 'Block Text', '2563EB', 'EFF6FF')

caracter('Boton', 'Boton', '<w:b /><w:color w:val="0F172A" /><w:sz w:val="19" /><w:bdr w:val="single" w:sz="4" w:space="0" w:color="CBD5E1" /><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9" />')
caracter('Ruta', 'Ruta', '<w:b /><w:color w:val="1E3A8A" />')
caracter('EtiquetaVerde', 'EtiquetaVerde', '<w:b /><w:color w:val="166534" /><w:shd w:val="clear" w:color="auto" w:fill="DCFCE7" />')
caracter('EtiquetaNaranja', 'EtiquetaNaranja', '<w:b /><w:color w:val="9A3412" /><w:shd w:val="clear" w:color="auto" w:fill="FFEDD5" />')
caracter('EtiquetaRoja', 'EtiquetaRoja', '<w:b /><w:color w:val="991B1B" /><w:shd w:val="clear" w:color="auto" w:fill="FEE2E2" />')
caracter('EtiquetaAzul', 'EtiquetaAzul', '<w:b /><w:color w:val="1E40AF" /><w:shd w:val="clear" w:color="auto" w:fill="DBEAFE" />')
caracter('EtiquetaAmbar', 'EtiquetaAmbar', '<w:b /><w:color w:val="92400E" /><w:shd w:val="clear" w:color="auto" w:fill="FEF3C7" />')

# Tabla con bordes suaves y encabezado sombreado.
quitar('Table')
nuevos.append('''<w:style w:type="table" w:default="1" w:styleId="Table"><w:name w:val="Table" /><w:basedOn w:val="TableNormal" /><w:qFormat />
<w:pPr><w:spacing w:before="0" w:after="0" /></w:pPr><w:rPr><w:sz w:val="18" /><w:szCs w:val="18" /></w:rPr>
<w:tblPr><w:tblInd w:w="0" w:type="dxa" /><w:tblBorders>
<w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1" /><w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1" />
<w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1" /><w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1" />
<w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0" /><w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0" />
</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa" /><w:left w:w="100" w:type="dxa" /><w:bottom w:w="60" w:type="dxa" /><w:right w:w="100" w:type="dxa" /></w:tblCellMar></w:tblPr>
<w:tblStylePr w:type="firstRow"><w:rPr><w:b /><w:color w:val="1E3A8A" /></w:rPr><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="EEF2FF" /></w:tcPr></w:tblStylePr>
</w:style>''')

estilos = estilos.replace('</w:styles>', '\n'.join(nuevos) + '\n</w:styles>')
open(os.path.join(x, 'word/styles.xml'), 'w', encoding='utf-8').write(estilos)

# Pie de página con número de página.
open(os.path.join(x, 'word/footer1.xml'), 'w', encoding='utf-8').write(f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr {W} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:p><w:pPr><w:jc w:val="right" /></w:pPr>
<w:r><w:rPr><w:color w:val="94A3B8" /><w:sz w:val="16" /></w:rPr><w:t xml:space="preserve">Lumea Med · Guía paso a paso de los módulos clínicos · Página </w:t></w:r>
<w:r><w:rPr><w:color w:val="94A3B8" /><w:sz w:val="16" /></w:rPr><w:fldChar w:fldCharType="begin" /></w:r>
<w:r><w:rPr><w:color w:val="94A3B8" /><w:sz w:val="16" /></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>
<w:r><w:rPr><w:color w:val="94A3B8" /><w:sz w:val="16" /></w:rPr><w:fldChar w:fldCharType="separate" /></w:r>
<w:r><w:rPr><w:color w:val="94A3B8" /><w:sz w:val="16" /></w:rPr><w:t>1</w:t></w:r>
<w:r><w:rPr><w:color w:val="94A3B8" /><w:sz w:val="16" /></w:rPr><w:fldChar w:fldCharType="end" /></w:r></w:p></w:ftr>''')
rels_p = os.path.join(x, 'word/_rels/document.xml.rels')
rels = open(rels_p, encoding='utf-8').read()
if 'footer1.xml' not in rels:
    rels = rels.replace('</Relationships>', '<Relationship Id="rIdPie1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>')
    open(rels_p, 'w', encoding='utf-8').write(rels)
ct_p = os.path.join(x, '[Content_Types].xml')
ct = open(ct_p, encoding='utf-8').read()
if 'footer1.xml' not in ct:
    ct = ct.replace('</Types>', '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>')
    open(ct_p, 'w', encoding='utf-8').write(ct)

# Página carta con márgenes de 0.75 pulgadas.
doc_p = os.path.join(x, 'word/document.xml')
doc = open(doc_p, encoding='utf-8').read()
doc = re.sub(r'<w:sectPr.*?</w:sectPr>', '', doc, flags=re.S)
if 'xmlns:r=' not in doc[:2000]:
    doc = doc.replace('<w:document ', '<w:document xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ', 1)
doc = doc.replace('</w:body>', '<w:sectPr><w:footerReference w:type="default" r:id="rIdPie1" /><w:pgSz w:w="12240" w:h="15840" />'
                  '<w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="567" w:footer="567" w:gutter="0" /></w:sectPr></w:body>')
open(doc_p, 'w', encoding='utf-8').write(doc)

if os.path.exists(salida): os.remove(salida)
with zipfile.ZipFile(salida, 'w', zipfile.ZIP_DEFLATED) as z:
    z.write(os.path.join(x, '[Content_Types].xml'), '[Content_Types].xml')
    for raiz, _, archivos in os.walk(x):
        for a in sorted(archivos):
            ruta = os.path.join(raiz, a)
            rel = os.path.relpath(ruta, x)
            if rel != '[Content_Types].xml': z.write(ruta, rel)
print('ok', salida)
