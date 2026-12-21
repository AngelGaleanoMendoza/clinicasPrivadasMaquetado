// Reporte «Control de Inventario» en PDF (Inventario → Reportes): las ventas y
// compras anuladas no cuentan en entradas/salidas del mes ni del año, ni salen
// en los últimos movimientos.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');

function extraer(name) {
  const start = source.search(new RegExp('^(async )?function ' + name + '\\(', 'm'));
  assert(start >= 0, 'No se encontró ' + name);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}
const ahora = new Date();
const mes = `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}`;
const ctx = { C:{ comp:[], prov:[] }, _comprasDisponibles:true, salida:null };
vm.createContext(ctx);
vm.runInContext([
  `const hoy = () => '${mes}-15';`,
  'const getClinicaConfig = () => ({ nombreClinica:"Clínica de prueba" });',
  'const escAttr = s => String(s ?? "");',
  'const formatFecha = s => s;',
  'const _htmlValorInventario = () => "";',
  'const _resumenCostoSalidas = movs => "<!--salidas:" + movs.length + "-->";',
  'const pdfAbrir = (t, body) => { salida = body; };',
  /^const _cruceInventario = .*$/m.exec(source)[0], /^const _motivoCompra = .*$/m.exec(source)[0],
  ...['_nombreProveedor', '_anulacionesEmparejadas', '_totalesLineasCompra', '_emparejarMovimientos', '_cruceCompras', 'imprimirReporteInventario'].map(extraer)
].join('\n'), ctx);

ctx.C.inv = [
  { id:1, nombre:'Balanza', categoria:'equipo', unidad:'unidad', stock:0, stockMin:0 },
  { id:2, nombre:'Silla', categoria:'general', unidad:'unidad', stock:3, stockMin:0 }
];
ctx.C.mov = [
  { id:1, invId:1, tipo:'entrada', cantidad:2, fecha:`${mes}-01`, motivo:'Compra a Proveedor A · Fact. 10' },
  { id:2, invId:1, tipo:'salida', cantidad:1, fecha:`${mes}-04`, motivo:'Venta 4840 · Cliente' },
  { id:3, invId:1, tipo:'salida', cantidad:1, fecha:`${mes}-04`, motivo:'Venta 4840 · Cliente' },
  { id:4, invId:1, tipo:'entrada', cantidad:1, fecha:`${mes}-10`, motivo:'Anulación de venta 4840' },
  { id:5, invId:1, tipo:'salida', cantidad:1, fecha:`${mes}-11`, motivo:'Venta 4841 · Cliente' },
  { id:6, invId:2, tipo:'entrada', cantidad:5, fecha:`${mes}-02`, motivo:'Compra a Proveedor B · Fact. 20' },
  { id:7, invId:2, tipo:'salida', cantidad:5, fecha:`${mes}-03`, motivo:'Anulación de compra a Proveedor B · Fact. 20' },
  { id:8, invId:2, tipo:'entrada', cantidad:3, fecha:`${mes}-05`, motivo:'Compra a Proveedor B · Fact. 21' }
];
ctx.imprimirReporteInventario();
const body = ctx.salida;
const kpi = lbl => Number(new RegExp('kpi-val">(\\d+)</div><div class="kpi-lbl">' + lbl).exec(body)[1]);
assert.equal(kpi('Entradas este mes'), 5, 'entradas: 2 de la balanza + 3 de la silla');
assert.equal(kpi('Salidas este mes'), 2, 'salidas: una venta 4840 vigente + la 4841');
assert.match(body, /<!--salidas:2-->/, 'el costo de salidas usa solo las vigentes');
assert.match(body, />4<\/div>\s*<div[^>]*>MOVIMIENTOS TOTALES/, 'movimientos del año sin las anuladas');
assert.doesNotMatch(body, /Anulación de/, 'las anulaciones no salen en los movimientos');
assert.match(body, /Solo cuentan las ventas y compras vigentes/);
console.log('OK: reporte de inventario en PDF — sin ventas ni compras anuladas.');
