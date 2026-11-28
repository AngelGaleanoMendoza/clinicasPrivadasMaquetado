// Control de inventario en Excel (Inventario → Reportes): datos del mes por
// producto y el libro que arma el worker con el formato del maestro de inventario.
// Sin navegador: el worker se ejecuta en un contexto con importScripts simulado.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function extraer(name) {
  const start = source.search(new RegExp('^(async )?function ' + name + '\\(', 'm'));
  assert(start >= 0, 'No se encontró ' + name);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}
const lineaConst = name => { const m = new RegExp('^const ' + name + ' = .*$', 'm').exec(source); assert(m, 'No se encontró ' + name); return m[0]; };

const ctx = { C:{}, currentClinica:{ tipo:'empresa_medica' } };
vm.createContext(ctx);
vm.runInContext([
  'const esEmpresaMedica = () => currentClinica.tipo === "empresa_medica";',
  'const _r2 = n => Math.round((Number(n) || 0) * 100) / 100;',
  'const _r4 = n => Math.round((Number(n) || 0) * 10000) / 10000;',
  lineaConst('_CATEGORIAS_INV_TXT'),
  ...['fechaLocal', '_costoLineaInventario', '_datosControlInventario'].map(extraer)
].join('\n'), ctx);

// Mouse: hoy hay 7. En noviembre entraron 10 y salieron 8; en diciembre salieron 2.
ctx.C.inv = [
  { id:1, nombre:'Mouse inalámbrico', sku:'GEN-M8000', categoria:'general', unidad:'unidad', stock:7, costo:352 },
  { id:2, nombre:'Marcador permanente', sku:'ART-041', categoria:'papeleria', unidad:'unidad', stock:3, costo:null },
  { id:3, nombre:'Teclado USB', sku:'', categoria:'general', unidad:'unidad', stock:0, costo:120 }
];
ctx.C.mov = [
  { id:1, invId:1, tipo:'entrada', cantidad:10, fecha:'2026-11-03', motivo:'Compra a Proveedor A' },
  { id:2, invId:1, tipo:'salida', cantidad:8, fecha:'2026-11-20', motivo:'Venta F-0001 · Cliente' },
  { id:3, invId:1, tipo:'salida', cantidad:2, fecha:'2026-12-02', motivo:'Venta F-0002 · Cliente' },
  { id:4, invId:2, tipo:'entrada', cantidad:3, fecha:'2026-10-15', motivo:'Excel · Existencia inicial' }
];
ctx.C.ventas = [
  { estado:'registrada', fecha:'2026-11-20', items:[{ invId:1, cantidad:8, costo:350, subtotal:5600 }] },
  { estado:'anulada', fecha:'2026-11-21', items:[{ invId:1, cantidad:1, costo:350, subtotal:700 }] },
  { estado:'registrada', saldoInicial:true, fecha:'2026-11-01', items:[] },
  { estado:'registrada', fecha:'2026-12-02', items:[{ invId:1, cantidad:2, costo:352, subtotal:1400 }] }
];
const datos = JSON.parse(JSON.stringify(ctx._datosControlInventario('2026-11')));
const mouse = datos.filas.find(f => f.codigo === 'GEN-M8000');
assert.deepEqual([mouse.anterior, mouse.entrada, mouse.salida, mouse.saldo], [7, 10, 8, 9], 'Al 30 de noviembre había 9 (las 7 de hoy + 2 que salieron en diciembre); antes del mes, 9 − 10 + 8 = 7');
assert.deepEqual([mouse.costo, mouse.costoVenta, mouse.venta, mouse.utilidad, mouse.valor], [352, 2800, 5600, 2800, 3168],
  'Costo y venta del mes según las facturas; las anuladas y los saldos iniciales no cuentan');
const marcador = datos.filas.find(f => f.codigo === 'ART-041');
assert.deepEqual([marcador.anterior, marcador.saldo, marcador.costo, marcador.valor], [3, 3, null, null], 'Sin costo queda pendiente, no en cero');
assert.deepEqual(datos.filas.map(f => f.grupo), ['General', 'General', 'Papelería'], 'Agrupado por categoría y ordenado');
assert.equal(datos.mes, 'Noviembre - 2026');
assert.deepEqual(datos.movimientos.map(m => [m.fecha, m.codigo, m.tipo, m.cantidad]), [['2026-11-03', 'GEN-M8000', 'Entrada', 10], ['2026-11-20', 'GEN-M8000', 'Salida', 8]]);

// En una clínica no hay ventas: el costo de venta es lo que salió por su costo.
ctx.currentClinica.tipo = 'clinica';
const clinica = JSON.parse(JSON.stringify(ctx._datosControlInventario('2026-11'))).filas.find(f => f.codigo === 'GEN-M8000');
assert.deepEqual([clinica.costoVenta, clinica.venta, clinica.utilidad], [2816, null, null]);

// El worker arma el libro con el formato del maestro.
const XLSX = require(path.join(root, 'js/vendor/xlsx-0.20.3.full.min.js'));
const worker = { XLSX, importScripts:() => {}, postMessage:null };
vm.createContext(worker);
worker.self = worker;
vm.runInContext(fs.readFileSync(path.join(root, 'js/control-inventario-xlsx.js'), 'utf8'), worker);
let salida = null;
worker.postMessage = m => { salida = m; };
worker.onmessage({ data:{ ...datos, empresa:'Distribuidora Demo', generado:'28/11/2026 10:00' } });
assert(!salida.error, salida.error);
const libro = XLSX.read(salida.archivo, { type:'array', cellNF:true });
assert.deepEqual(libro.SheetNames, ['Maestro de inventario', 'Movimientos del mes']);
const hoja = libro.Sheets['Maestro de inventario'];
const v = ref => hoja[ref]?.v;
assert.equal(v('A1'), 'Distribuidora Demo');
assert.equal(v('B4'), 'Noviembre - 2026');
assert.deepEqual(['A6', 'C6', 'G6'].map(v), ['Artículo', 'Unidades', 'Valores']);
assert.deepEqual(['A7', 'B7', 'C7', 'D7', 'E7', 'F7', 'G7', 'H7', 'I7', 'J7'].map(v),
  ['CÓDIGO DE INVENTARIO', 'DESCRIPCIÓN', 'SALDO ANTERIOR', 'ENTRADA', 'SALIDA', 'SALDO UNIDADES', 'COSTO X UNIDAD', 'COSTO DE VENTA', 'VENTA', 'UTILIDAD']);
assert.equal(v('A8'), 'General', 'Fila de categoría');
assert.deepEqual(['A9', 'B9', 'C9', 'D9', 'E9', 'F9', 'G9', 'H9', 'I9', 'J9', 'K9'].map(v), ['GEN-M8000', 'Mouse inalámbrico', 7, 10, 8, 9, 352, 2800, 5600, 2800, 3168]);
assert.equal(hoja.F9.f, 'ROUND(C9+D9-E9,3)', 'El saldo es fórmula');
assert.equal(hoja.J9.f, 'ROUND(I9-H9,2)', 'La utilidad es fórmula');
assert.equal(hoja.G9.z, '"C$" #,##0.00##;-"C$" #,##0.00##;"C$" 0.00');
assert.equal(v('A11'), 'Papelería');
assert.equal(hoja.G12, undefined, 'Costo pendiente: celda vacía');
assert.equal(v('A14'), 'Total general');
assert.deepEqual([v('H14'), v('I14'), v('J14')], [2800, 5600, 2800]);
assert.equal(hoja.H14.f, 'ROUND(SUM(H8:H12),2)', 'Desde la primera fila de datos; las filas de categoría están vacías en esa columna');
assert.equal(libro.Sheets['Movimientos del mes'].A2.t, 'n', 'Las fechas van como fecha de Excel');

// Botón en Inventario → Reportes, con su mes.
assert.match(html, /id="ctrl-inv-mes"/);
assert.match(html, /onclick="exportarControlInventarioExcel\(\)"/);
console.log('OK: control de inventario en Excel — saldos del mes, costo y venta, categorías, fórmulas, pendientes y movimientos.');
