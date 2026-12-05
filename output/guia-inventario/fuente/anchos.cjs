// Pone a cada captura el ancho con que va en la guía (PDF y Word leen el mismo atributo).
const fs = require('fs');
const anchos = {'00-flujo':100,'01-inicio':100,'02-inventario-productos':100,'02b-inventario-lista-completa':82,'03-producto-nuevo':52,
  '04-entrada-manual':60,'05-salida-manual':60,'06-compra-nueva':62,'06b-compra-totales':62,'06c-buscador-producto':62,'07-compras-lista':100,
  '08-compra-detalle':52,'09-pago-proveedor':44,'10-proveedores':100,'11-movimientos':74,'12-kardex':60,'13-calendario':66,'14-reportes':100,
  '15-ventas-lista':90,'16-venta-nueva':56,'17-venta-atrasada':66,'18-numero-repetido-aviso':62,'19-comparar-ventas':70,'20-venta-detalle':46,
  '21-cobro':44,'22-marcar-cobrada':44,'23-por-cobrar':100,'24-aviso-vencimientos':100,'25-carga-inventario':64,'26-cambiar-fecha-carga':64,
  '27-informe-maestro':64,'28-lumi-dia':92,'33-agregar-cajas':66,'34-kardex-despues':58,'30-tel-inventario':32,'31-tel-venta':32,'32-tel-salida':32};
const archivo = process.argv[2];
let html = fs.readFileSync(archivo, 'utf8');
const faltan = [];
html = html.replace(/<img src="img\/([^".]+)\.(jpg|png)"([^>]*)>/g, (todo, nombre, ext, resto) => {
  const a = anchos[nombre];
  if (a == null) { faltan.push(nombre); return todo; }
  resto = resto.replace(/\s*width="[^"]*"/, '').replace(/\s*style="[^"]*"/, '');
  const estilo = /^3[0-2]-/.test(nombre) ? '' : ` style="width:${a}%"`;
  return `<img src="img/${nombre}.${ext}"${resto} width="${a}%"${estilo}>`;
});
html = html.replace(/<figure class="(medio|angosto)">/g, '<figure>');
fs.writeFileSync(archivo, html);
console.log('sin ancho:', faltan);
