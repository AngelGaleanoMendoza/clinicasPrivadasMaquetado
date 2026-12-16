"""Convierte guia.html en una versión que pandoc pasa bien a Word (estilos con data-custom-style)."""
import re, sys

entrada, salida = sys.argv[1], sys.argv[2]
h = open(entrada, encoding='utf-8').read()

# Fuera los estilos de pantalla e impresión.
h = re.sub(r'<style>.*?</style>', '', h, flags=re.S)

# Portada: título y subtítulo como estilos de Word, no como capítulo.
def portada(m):
    bloque = m.group(0)
    bajada = re.search(r'<p class="bajada">(.*?)</p>', bloque, re.S).group(1)
    datos = re.findall(r'<div><strong>(.*?)</strong>(.*?)</div>', bloque, re.S)
    filas = ''.join(f'<p><strong>{t}:</strong> {d}</p>' for t, d in datos)
    return ('<div data-custom-style="Subtitle"><p>LUMEA MED · MANUAL DE USUARIO</p></div>'
            '<div data-custom-style="Title"><p>Guía paso a paso de los módulos clínicos</p></div>'
            f'<div data-custom-style="Subtitle"><p>{bajada}</p></div>'
            '<p><img src="img/00-flujo.png" alt="Recorrido del paciente" width="100%"></p>' + filas)
h = re.sub(r'<section class="portada">.*?</section>', portada, h, flags=re.S)

# Índice: en Word se navega con el panel de navegación.
h = re.sub(r'<div class="indice">', '<div data-custom-style="AvisoNota"><p><strong>Consejo:</strong> en Word abre <strong>Vista › Panel de navegación</strong> para saltar a cualquier sección.</p></div><div>', h)
h = re.sub(r'<a href="#[^"]*">(.*?)</a>', r'\1', h)

# Número del capítulo con su espacio.
h = re.sub(r'<span class="num">(\d+)</span>', r'\1. ', h)

# Avisos.
clases = {'importante': 'AvisoImportante', 'alerta': 'AvisoAlerta', 'sistema': 'AvisoSistema'}
h = re.sub(r'<blockquote class="(\w+)">', lambda m: f'<div data-custom-style="{clases.get(m.group(1), "AvisoNota")}">', h)
h = h.replace('<blockquote>', '<div data-custom-style="AvisoNota">').replace('</blockquote>', '</div>')

# Botones, rutas y etiquetas de color.
h = h.replace('<span class="boton">', '<span data-custom-style="Boton">')
h = h.replace('<span class="ruta">', '<span data-custom-style="Ruta">')
etiquetas = {'t-verde': 'EtiquetaVerde', 't-naranja': 'EtiquetaNaranja', 't-rojo': 'EtiquetaRoja', 't-azul': 'EtiquetaAzul', 't-ambar': 'EtiquetaAmbar'}
h = re.sub(r'<span class="tag (t-\w+)">', lambda m: f'<span data-custom-style="{etiquetas[m.group(1)]}">', h)

# Lista de verificación con casillas.
h = re.sub(r'<ul class="checklist">(.*?)</ul>', lambda m: '<ul>' + m.group(1).replace('<li>', '<li>☐ ') + '</ul>', h, flags=re.S)

# Capturas del teléfono, una al lado de la otra en una tabla sin encabezado.
def telefonos(m):
    figs = re.findall(r'<img src="([^"]+)" alt="([^"]*)"[^>]*>\s*<figcaption>(.*?)</figcaption>', m.group(1), re.S)
    celdas = ''.join(f'<td><p><img src="{s}" alt="{a}" width="2in"></p><p>{c}</p></td>' for s, a, c in figs)
    return f'<table><tbody><tr>{celdas}</tr></tbody></table>'
h = re.sub(r'<div class="telefonos">(.*?)</div>', telefonos, h, flags=re.S)

# Capturas verticales (con max-height en el PDF): en Word, a un ancho moderado.
h = re.sub(r'(<img [^>]*?)\s*style="max-height:[^"]*"', r'\1 width="4.3in"', h)
# Dos figuras lado a lado: una debajo de la otra en Word.
h = h.replace('<div class="dos">', '<div>')
# El ancho de las capturas va en pulgadas sobre 7" de texto útil.
h = re.sub(r'(<img [^>]*?)width="(\d+)%"', lambda m: f'{m.group(1)}width="{int(m.group(2)) * 7 / 100:.2f}in"', h)
h = re.sub(r'(<img [^>]*?)\s*style="width:\d+%"', r'\1', h)

# Sin <title>: pandoc lo pondría como un segundo título en la portada.
h = re.sub(r'<title>.*?</title>', '', h, flags=re.S)

# Tablas a todo el ancho: anchos de columna desde los encabezados.
def columnas(m):
    tabla = m.group(0)
    fila = re.search(r'<tr>(.*?)</tr>', tabla, re.S).group(1)
    celdas = re.findall(r'<t[hd]( style="width:(\d+)%")?', fila)
    fijos = [int(w) if w else None for _, w in celdas]
    libres = [i for i, w in enumerate(fijos) if w is None]
    resto = max(0, 100 - sum(w for w in fijos if w))
    anchos = [w if w is not None else resto / len(libres) for w in fijos]
    cols = ''.join(f'<col width="{a:.0f}%">' for a in anchos)
    return re.sub(r'^<table[^>]*>', lambda t: t.group(0) + f'<colgroup>{cols}</colgroup>', tabla)
h = re.sub(r'<table[^>]*>.*?</table>', columnas, h, flags=re.S)

open(salida, 'w', encoding='utf-8').write(h)
print('ok')
