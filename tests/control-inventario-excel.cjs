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

const fromCompra = source.slice(source.indexOf('\nconst fromCompra '), source.indexOf('\nconst fromCliCom '));
const ctx = { C:{ prov:[], comp:[] }, currentClinica:{ tipo:'empresa_medica' }, _comprasDisponibles:true };
vm.createContext(ctx);
vm.runInContext([
  'const esEmpresaMedica = () => currentClinica.tipo === "empresa_medica";',
  'const _r2 = n => Math.round((Number(n) || 0) * 100) / 100;',
  'const _r4 = n => Math.round((Number(n) || 0) * 10000) / 10000;',
  lineaConst('_CATEGORIAS_INV_TXT'),
  lineaConst('_cantTexto'),
  lineaConst('_motivoCompra'),
  lineaConst('fmtC'),
  fromCompra.replace('const fromCompra', 'fromCompra'),
  lineaConst('_cruceInventario'),
  ...['fechaLocal', '_nombreProveedor', '_costoLineaInventario', '_anulacionesEmparejadas', '_totalesLineasCompra', '_emparejarMovimientos', '_cruceCompras',
    '_datosControlInventario'].map(extraer)
].join('\n'), ctx);
const compra = x => ctx.fromCompra({ estado:'registrada', numero_factura:null, iva:0, compra_items:[], ...x });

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
ctx.C.prov = [{ id:1, nombre:'Proveedor A' }];
ctx.C.comp = [compra({ id:1, proveedor_id:1, fecha:'2026-11-03', subtotal:3520, iva:528, total:4048,
  compra_items:[{ id:1, inventario_id:1, descripcion:'Mouse inalámbrico', cantidad:10, costo_unitario:352, subtotal:3520, iva_pct:15, iva:528 }] })];
const datos = JSON.parse(JSON.stringify(ctx._datosControlInventario('2026-11')));
const mouse = datos.filas.find(f => f.codigo === 'GEN-M8000');
assert.deepEqual([mouse.anterior, mouse.entrada, mouse.salida, mouse.saldo], [7, 10, 8, 9], 'Al 30 de noviembre había 9 (las 7 de hoy + 2 que salieron en diciembre); antes del mes, 9 − 10 + 8 = 7');
assert.deepEqual([mouse.costo, mouse.costoVenta, mouse.venta, mouse.utilidad, mouse.valor], [352, 2800, 5600, 2800, 3168],
  'Costo y venta del mes según las facturas; las anuladas y los saldos iniciales no cuentan');
const marcador = datos.filas.find(f => f.codigo === 'ART-041');
assert.deepEqual([marcador.anterior, marcador.saldo, marcador.costo, marcador.valor], [3, 3, null, null], 'Sin costo queda pendiente, no en cero');
assert.deepEqual(datos.filas.map(f => f.grupo), ['General', 'General', 'Papelería'], 'Agrupado por categoría y ordenado');
assert.equal(datos.mes, 'Noviembre - 2026');
assert.deepEqual(datos.movimientos.map(m => [m.fecha, m.codigo, m.tipo, m.cantidad, m.comprado]),
  [['2026-11-03', 'GEN-M8000', 'Entrada', 10, 4048], ['2026-11-20', 'GEN-M8000', 'Salida', 8, null]], 'La compra lleva lo que se pagó, con IVA; la venta no lleva monto');
assert.deepEqual(datos.compras, { facturas:1, subtotal:3520, iva:528, total:4048, avisos:[] });
assert.ok(datos.notas.some(n => /Total comprado en el mes: C\$ 4,048\.00 en 1 compra, con IVA/.test(n)));

// En una clínica no hay ventas: el costo de venta es lo que salió por su costo.
ctx.currentClinica.tipo = 'clinica';
const datosClinica = JSON.parse(JSON.stringify(ctx._datosControlInventario('2026-11')));
const clinica = datosClinica.filas.find(f => f.codigo === 'GEN-M8000');
assert.equal(datosClinica.compras, null, 'El total comprado es solo de empresa privada');
assert.ok(datosClinica.movimientos.every(m => !('comprado' in m)) && !datosClinica.notas.some(n => /comprado/.test(n)));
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
// Movimientos del mes en empresa privada: total comprado arriba, monto junto a la cantidad y suma al final.
const movs = libro.Sheets['Movimientos del mes'];
const vm1 = refs => refs.map(r => movs[r]?.v);
assert.equal(movs.A1.v, 'Movimientos del mes · Noviembre - 2026');
assert.deepEqual(vm1(['A2', 'B2', 'C2', 'A3', 'B3', 'C3', 'A4', 'B4']), ['Total comprado', 4048, 'con IVA, en 1 compra del mes', 'Subtotal', 3520, 'sin IVA', 'IVA', 528]);
assert.equal(movs.B2.z, '"C$" #,##0.00;-"C$" #,##0.00;"C$" 0.00');
assert.deepEqual(vm1(['A7', 'B7', 'C7', 'D7', 'E7', 'F7', 'G7']), ['FECHA', 'CÓDIGO', 'PRODUCTO', 'TIPO', 'CANTIDAD', 'TOTAL COMPRADO (CON IVA)', 'MOTIVO'], 'El total comprado va después de la cantidad');
assert.equal(movs.A8.t, 'n', 'Las fechas van como fecha de Excel');
assert.deepEqual(vm1(['E8', 'F8', 'G8', 'E9', 'F9']), [10, 4048, 'Compra a Proveedor A', 8, undefined]);
assert.deepEqual(vm1(['A10', 'F10', 'A11', 'F11']), [undefined, undefined, 'Total comprado', 4048], 'Una fila vacía deja el total fuera del filtro');
assert.equal(movs.F11.f, 'SUBTOTAL(109,F8:F9)', 'Al filtrar suma solo lo que se ve');
assert.equal(movs['!autofilter'].ref, 'A7:G9');
// En una clínica la hoja sigue como estaba.
worker.onmessage({ data:{ ...datosClinica, empresa:'Clínica Demo', generado:'28/11/2026 10:00' } });
const movsClinica = XLSX.read(salida.archivo, { type:'array' }).Sheets['Movimientos del mes'];
assert.deepEqual(['A1', 'B1', 'C1', 'D1', 'E1', 'F1', 'G1'].map(r => movsClinica[r]?.v), ['FECHA', 'CÓDIGO', 'PRODUCTO', 'TIPO', 'CANTIDAD', 'MOTIVO', undefined]);
assert.deepEqual([movsClinica.A2.t, movsClinica['!autofilter'].ref, movsClinica['!ref']], ['n', 'A1:F3', 'A1:F3']);

// Anulaciones: una venta o compra anulada no cuenta ni como salida ni como entrada.
// Balanza (caso Medicsa): la venta 4840 se registró 3 veces y 2 se anularon, una el
// 30/11 y otra en diciembre; la compra de sillas se anuló el 27/11. Solo queda lo vigente.
// Camilla: se vendieron 15 en noviembre y su entrada quedó con fecha de diciembre.
ctx.currentClinica.tipo = 'empresa_medica';
ctx.C.inv.push({ id:4, nombre:'Camilla reclinable', sku:'', categoria:'equipo', unidad:'unidad', stock:0, costo:10100 },
  { id:5, nombre:'Balanza', sku:'EQ-1', categoria:'equipo', unidad:'unidad', stock:0, costo:21682 },
  { id:6, nombre:'Silla ejecutiva', sku:'', categoria:'general', unidad:'unidad', stock:0, costo:4200 });
ctx.C.mov.push({ id:10, invId:4, tipo:'salida', cantidad:10, fecha:'2026-11-10', motivo:'Venta 4858 · MINSA' },
  { id:11, invId:4, tipo:'salida', cantidad:5, fecha:'2026-11-17', motivo:'Venta 4881 · MINSA' },
  { id:12, invId:4, tipo:'entrada', cantidad:15, fecha:'2026-12-05', motivo:'Compra a Proveedor B · Fact. 77' },
  { id:13, invId:5, tipo:'entrada', cantidad:1, fecha:'2026-11-03', motivo:'Compra a Proveedor C · Fact. 173' },
  { id:20, invId:5, tipo:'salida', cantidad:1, fecha:'2026-11-04', motivo:'Venta 4840 · Hospital' },
  { id:21, invId:5, tipo:'entrada', cantidad:1, fecha:'2026-11-30', motivo:'Anulación de venta 4840' },
  { id:22, invId:5, tipo:'salida', cantidad:1, fecha:'2026-11-04', motivo:'Venta 4840 · Hospital' },
  { id:23, invId:5, tipo:'entrada', cantidad:1, fecha:'2026-12-01', motivo:'Anulación de venta 4840' },
  { id:24, invId:5, tipo:'salida', cantidad:1, fecha:'2026-11-04', motivo:'Venta 4840 · Hospital' },
  { id:30, invId:6, tipo:'entrada', cantidad:5, fecha:'2026-11-04', motivo:'Compra a Los Primos · Fact. 2179' },
  { id:31, invId:6, tipo:'salida', cantidad:5, fecha:'2026-11-27', motivo:'Anulación de compra a Los Primos · Fact. 2179' });
assert.deepEqual([...ctx._anulacionesEmparejadas(ctx.C.mov)].sort((a, b) => a - b), [20, 21, 22, 23, 30, 31], 'Cada anulación se lleva la salida o entrada que anuló');
const datos2 = JSON.parse(JSON.stringify(ctx._datosControlInventario('2026-11')));
const balanza = datos2.filas.find(f => f.nombre === 'Balanza');
assert.deepEqual([balanza.anterior, balanza.entrada, balanza.salida, balanza.saldo], [0, 1, 1, 0], 'Entró 1 y se vendió 1: las dos ventas anuladas no cuentan');
const silla = datos2.filas.find(f => f.nombre === 'Silla ejecutiva');
assert.deepEqual([silla.entrada, silla.salida, silla.saldo], [0, 0, 0], 'La compra anulada no es entrada ni su anulación salida');
assert.ok(!datos2.movimientos.some(x => /^Anulación/.test(x.motivo)), 'La hoja de movimientos no muestra anulaciones');
assert.equal(datos2.movimientos.filter(x => x.producto === 'Balanza').length, 2, 'Balanza: su compra y la venta vigente');
const camilla = datos2.filas.find(f => f.nombre === 'Camilla reclinable');
assert.deepEqual([camilla.anterior, camilla.entrada, camilla.salida, camilla.saldo], [0, 0, 15, -15], 'La entrada de diciembre no cuenta en noviembre');
const rc = datos2.revisar.find(x => x.nombre === 'Camilla reclinable');
assert.match(rc.causa, /15 unidades en entradas con fecha posterior al mes: 15 unidades el 05\/12\/2026 \(Compra a Proveedor B · Fact\. 77\)/);
assert.match(rc.accion, /corrige la fecha de esa compra o carga/);
assert.deepEqual(datos2.revisar.map(x => x.nombre), ['Camilla reclinable'], 'Solo la camilla: la balanza ya no tiene repetidas ni negativo');
assert.ok(datos2.notas.some(n => /1 producto cierra el mes en negativo/.test(n)));
assert.ok(datos2.notas.some(n => /anulada no aparece como salida ni como entrada/.test(n)));
// Una venta repetida de verdad (sin anulación) sí se señala.
ctx.C.mov.push({ id:40, invId:6, tipo:'salida', cantidad:2, fecha:'2026-11-05', motivo:'Venta 4900 · Cliente' },
  { id:41, invId:6, tipo:'salida', cantidad:2, fecha:'2026-11-05', motivo:'Venta 4900 · Cliente' });
const datos3 = JSON.parse(JSON.stringify(ctx._datosControlInventario('2026-11')));
assert.match(datos3.revisar.find(x => x.nombre === 'Silla ejecutiva').causa, /Venta 4900 el 05\/11\/2026, 2 veces 2 unidades/);
worker.onmessage({ data:{ ...datos2, empresa:'Distribuidora Demo', generado:'18/12/2026 13:34' } });
assert(!salida.error, salida.error);
const libro2 = XLSX.read(salida.archivo, { type:'array' });
assert.deepEqual(libro2.SheetNames, ['Maestro de inventario', 'Movimientos del mes', 'Revisar saldos']);
const rev = libro2.Sheets['Revisar saldos'];
assert.deepEqual(['A4', 'B4', 'C4', 'D4', 'E4'].map(r => rev[r]?.v), ['CÓDIGO', 'PRODUCTO', 'SALDO DEL MES', 'POR QUÉ', 'QUÉ HACER']);
assert.deepEqual([rev.B5.v, rev.C5.v], ['Camilla reclinable', -15]);

// ── Total comprado por renglón ──
// Cada entrada por compra toma el monto de su línea en la factura y todas juntas
// suman lo mismo que «Total comprado» en Inventario › Compras.
let idLinea = 0;
const linea = (inv, cantidad, costo, iva = null, mas = {}) => ({ id:++idLinea, inventario_id:inv, descripcion:'P' + inv, cantidad, costo_unitario:costo,
  subtotal:Math.round(cantidad * costo * 100) / 100, iva_pct:iva == null ? null : (iva ? 15 : 0), iva, ...mas });
const factura = (id, fecha, proveedor, numero, items, iva, mas = {}) => {
  const subtotal = Math.round(items.reduce((s, i) => s + i.subtotal, 0) * 100) / 100;
  return { id, fecha, proveedor_id:proveedor, numero_factura:numero, subtotal, iva, total:Math.round((subtotal + iva) * 100) / 100, compra_items:items, estado:'registrada', ...mas };
};
const entrada = (id, invId, cantidad, fecha, motivo) => ({ id, invId, tipo:'entrada', cantidad, fecha, motivo });
ctx.C.inv = [1, 2, 3, 4, 5].map(id => ({ id, nombre:'P' + id, sku:'', categoria:'general', unidad:'unidad', stock:500, costo:10 }));
ctx.C.ventas = [];
ctx.C.prov = [{ id:1, nombre:'Alfa' }, { id:2, nombre:'Beta, S.A.' }];
const filas = [
  // Un producto gravado y otro exento en la misma factura.
  factura(10, '2026-11-05', 1, '100', [linea(1, 10, 100, 150), linea(2, 4, 25.5, 0)], 150),
  // Anterior al IVA por producto: 15 % de 100.01 repartido en tres líneas (15.00 en total).
  factura(11, '2026-11-06', 1, '101', [linea(1, 1, 33.33), linea(2, 1, 33.34), linea(3, 1, 33.34)], 15),
  // El mismo producto y cantidad el mismo día en dos facturas, y dos veces en una tercera.
  factura(12, '2026-11-17', 1, '200', [linea(4, 1, 80, 0)], 0),
  factura(13, '2026-11-17', 1, '201', [linea(4, 1, 95, 0)], 0),
  factura(14, '2026-11-18', 1, '202', [linea(4, 2, 10, 0), linea(4, 2, 12, 0)], 0),
  // Al proveedor se le corrigió el nombre después: el movimiento conserva el anterior.
  factura(15, '2026-11-20', 2, '300', [linea(5, 3, 40, 0)], 0),
  factura(16, '2026-11-21', 2, null, [linea(5, 6, 40, 0)], 0),
  // Dos proveedores con el mismo número de factura, y dos facturas del proveedor renombrado.
  factura(20, '2026-11-24', 1, '500', [linea(3, 8, 5, 0)], 0),
  factura(21, '2026-11-24', 2, '500', [linea(3, 8, 6, 0)], 0),
  factura(22, '2026-11-26', 2, '301', [linea(5, 1, 50, 0)], 0),
  factura(23, '2026-11-26', 2, '302', [linea(5, 1, 70, 0)], 0),
  // No cuentan: anulada, saldo inicial y de otro mes.
  factura(17, '2026-11-22', 1, '400', [linea(1, 7, 1000, 0)], 0, { estado:'anulada' }),
  factura(18, '2026-11-23', 1, '401', [], 0, { saldo_inicial:true, total:9999 }),
  factura(19, '2026-12-01', 1, '402', [linea(1, 9, 1000, 0)], 0)
];
ctx.C.comp = filas.map(ctx.fromCompra);
ctx.C.mov = [
  entrada(1, 1, 10, '2026-11-05', 'Compra a Alfa · Fact. 100'), entrada(2, 2, 4, '2026-11-05', 'Compra a Alfa · Fact. 100'),
  entrada(3, 1, 1, '2026-11-06', 'Compra a Alfa · Fact. 101'), entrada(4, 2, 1, '2026-11-06', 'Compra a Alfa · Fact. 101'), entrada(5, 3, 1, '2026-11-06', 'Compra a Alfa · Fact. 101'),
  // Los movimientos de cada par de facturas quedaron en el orden contrario.
  entrada(6, 4, 1, '2026-11-17', 'Compra a Alfa · Fact. 201'), entrada(7, 4, 1, '2026-11-17', 'Compra a Alfa · Fact. 200'),
  entrada(8, 4, 2, '2026-11-18', 'Compra a Alfa · Fact. 202'), entrada(9, 4, 2, '2026-11-18', 'Compra a Alfa · Fact. 202'),
  entrada(10, 5, 3, '2026-11-20', 'Compra a BETA S.A · Fact. 300'), entrada(11, 5, 6, '2026-11-21', 'Compra a BETA S.A'),
  entrada(20, 3, 8, '2026-11-24', 'Compra a Beta, S.A. · Fact. 500'), entrada(21, 3, 8, '2026-11-24', 'Compra a Alfa · Fact. 500'),
  entrada(22, 5, 1, '2026-11-26', 'Compra a BETA S.A · Fact. 302'), entrada(23, 5, 1, '2026-11-26', 'Compra a BETA S.A · Fact. 301'),
  entrada(12, 1, 7, '2026-11-22', 'Compra a Alfa · Fact. 400'), { ...entrada(13, 1, 7, '2026-11-25', 'Anulación de compra a Alfa · Fact. 400'), tipo:'salida' },
  entrada(14, 1, 20, '2026-11-01', 'Excel · Apertura de inventario · General'), entrada(15, 2, 3, '2026-11-02', 'Existencia inicial'), entrada(16, 3, 1, '2026-11-02', null),
  entrada(17, 1, 9, '2026-12-01', 'Compra a Alfa · Fact. 402')
];
const calcular = (mes = '2026-11') => JSON.parse(JSON.stringify(ctx._datosControlInventario(mes)));
const nov = calcular();
const montoDe = Object.fromEntries(nov.movimientos.map(m => [`${m.producto} ${m.cantidad} ${m.motivo}`, m.comprado]));
assert.equal(montoDe['P1 10 Compra a Alfa · Fact. 100'], 1150, 'Gravado: con su IVA');
assert.equal(montoDe['P2 4 Compra a Alfa · Fact. 100'], 102, 'Exento: sin IVA');
const repartida = nov.movimientos.filter(m => /Fact\. 101$/.test(m.motivo)).map(m => m.comprado);
assert.equal(Math.round(repartida.reduce((s, x) => s + x, 0) * 100), 11501, 'El IVA repartido suma exacto el total de la factura');
assert.ok(repartida.every(x => Math.abs(x - 38.34) <= 0.011), 'y cada línea lleva su parte: ' + repartida);
assert.deepEqual([montoDe['P4 1 Compra a Alfa · Fact. 200'], montoDe['P4 1 Compra a Alfa · Fact. 201']], [80, 95], 'Cada entrada toma el monto de su propia factura');
assert.deepEqual(nov.movimientos.filter(m => /Fact\. 202$/.test(m.motivo)).map(m => m.comprado), [20, 24], 'Dos líneas del mismo producto en una factura');
assert.deepEqual([montoDe['P5 3 Compra a BETA S.A · Fact. 300'], montoDe['P5 6 Compra a BETA S.A']], [120, 240], 'Con el proveedor renombrado también se encuentra');
assert.deepEqual([montoDe['P3 8 Compra a Alfa · Fact. 500'], montoDe['P3 8 Compra a Beta, S.A. · Fact. 500']], [40, 48], 'Mismo número de factura en dos proveedores');
assert.deepEqual([montoDe['P5 1 Compra a BETA S.A · Fact. 301'], montoDe['P5 1 Compra a BETA S.A · Fact. 302']], [50, 70], 'Del proveedor renombrado manda el número de factura');
assert.ok(nov.movimientos.filter(m => !/^Compra a /.test(m.motivo)).every(m => m.comprado === null), 'Apertura, existencia inicial y ajustes van sin monto');
assert.ok(!nov.movimientos.some(m => /Fact\. 40[012]/.test(m.motivo)), 'La anulada y la de diciembre no salen');
const vigentes = ctx.C.comp.filter(c => c.estado !== 'anulada' && !c.saldoInicial && c.fecha.startsWith('2026-11'));
const esperado = Math.round(vigentes.reduce((s, c) => s + c.total, 0) * 100) / 100;
assert.deepEqual([nov.compras.facturas, nov.compras.total, nov.compras.avisos], [11, esperado, []]);
assert.equal(esperado, 2154.01);
assert.equal(Math.round(nov.movimientos.reduce((s, m) => s + (m.comprado || 0), 0) * 100) / 100, esperado, 'Los renglones suman el total comprado');
assert.equal(calcular('2026-12').compras.total, 9000);

// Una factura sin su entrada y una entrada sin su factura se avisan en la hoja.
const movimientosCompletos = ctx.C.mov;
ctx.C.mov = movimientosCompletos.filter(m => m.id !== 1).concat(entrada(30, 3, 5, '2026-11-28', 'Compra a Alfa · Fact. 999'));
const conAvisos = calcular();
assert.equal(conAvisos.compras.total, esperado, 'El total del mes sigue siendo el de las facturas');
assert.deepEqual(conAvisos.compras.avisos, [
  'C$ 1,150.00 de lo comprado no tiene su entrada en esta lista:', '· P1 (Alfa · Fact. 100)',
  'Por eso los renglones de abajo suman C$ 1,004.01 y no C$ 2,154.01.',
  'Entradas por compra sin monto, porque no hay una factura vigente con ese producto, fecha y cantidad:', '· P3 (Alfa · Fact. 999)']);
worker.onmessage({ data:{ ...conAvisos, empresa:'Distribuidora Demo', generado:'21/12/2026 16:00' } });
const hojaAvisos = XLSX.read(salida.archivo, { type:'array' }).Sheets['Movimientos del mes'];
assert.deepEqual(['B2', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11', 'A12'].map(r => hojaAvisos[r]?.v), [esperado, ...conAvisos.compras.avisos, undefined, 'FECHA'], 'Los avisos van arriba, uno por fila, y corren el encabezado');
ctx.C.mov = movimientosCompletos;
// Una factura cuyo total no es la suma de sus productos, y otra que quedó sin productos.
const comprasCompletas = ctx.C.comp;
ctx.C.comp = [...comprasCompletas.map(c => c.numeroFactura === '200' ? { ...c, total:90 } : c),
  ctx.fromCompra(factura(30, '2026-11-29', 2, '777', [], 0, { subtotal:50, total:50 }))];
const descuadre = calcular();
assert.deepEqual(descuadre.compras.avisos, [
  'El total de la factura no es la suma de sus productos:', '· Alfa · Fact. 200: C$ 90.00 contra C$ 80.00', '· Beta, S.A. · Fact. 777: C$ 50.00 contra C$ 0.00',
  'Por eso los renglones de abajo suman C$ 2,154.01 y no C$ 2,214.01.']);
// Un centavo de redondeo en la factura no es un descuadre: va a su línea más grande.
assert.deepEqual(JSON.parse(JSON.stringify(ctx._totalesLineasCompra(ctx.fromCompra(factura(31, '2026-11-29', 1, '778', [linea(1, 1, 33.33, 0), linea(2, 1, 33.34, 0), linea(3, 1, 33.32, 0)], 0, { total:100 }))))), [33.33, 33.35, 33.32]);
// Con muchas, se nombran tres y se dice cuántas faltan.
ctx.C.comp = comprasCompletas;
ctx.C.mov = [];
const muchos = calcular().compras.avisos;
assert.deepEqual([muchos.length, muchos[0], muchos[4]], [6, 'C$ 2,154.01 de lo comprado no tiene su entrada en esta lista:', '· y 12 más']);
ctx.C.mov = movimientosCompletos;

// ── Dos compras iguales y se anula una ──
// La anulación solo dice proveedor y factura: sin mirar qué compra sigue vigente se llevaba
// la entrada más reciente, que podía ser la buena.
const salidaDe = (id, invId, cantidad, fecha, motivo) => ({ id, invId, tipo:'salida', cantidad, fecha, motivo });
const renglones = mes => calcular(mes).movimientos.map(m => [m.fecha, m.tipo, m.cantidad, m.comprado]);
const probar = (compras, movs, espera) => {
  ctx.C.comp = compras.map(ctx.fromCompra); ctx.C.mov = movs;
  for(const [mes, filas] of Object.entries(espera)) {
    assert.deepEqual(renglones(mes), filas, mes);
    assert.deepEqual(calcular(mes).compras.avisos, [], mes);
  }
};
const anulada = { estado:'anulada' };
// La misma factura registrada dos veces, la primera con la fecha equivocada.
probar([factura(1, '2026-11-28', 1, '77', [linea(1, 10, 100, 0)], 0, anulada), factura(2, '2026-12-02', 1, '77', [linea(1, 10, 100, 0)], 0)],
  [entrada(1, 1, 10, '2026-11-28', 'Compra a Alfa · Fact. 77'), entrada(2, 1, 10, '2026-12-02', 'Compra a Alfa · Fact. 77'), salidaDe(3, 1, 10, '2026-12-02', 'Anulación de compra a Alfa · Fact. 77')],
  { '2026-11':[], '2026-12':[['2026-12-02', 'Entrada', 10, 1000]] });
// Dos compras sin número al mismo proveedor: se anula la más vieja.
probar([factura(1, '2026-12-05', 1, null, [linea(1, 10, 100, 0)], 0, anulada), factura(2, '2026-12-12', 1, null, [linea(1, 10, 120, 0)], 0)],
  [entrada(1, 1, 10, '2026-12-05', 'Compra a Alfa'), entrada(2, 1, 10, '2026-12-12', 'Compra a Alfa'), salidaDe(3, 1, 10, '2026-12-13', 'Anulación de compra a Alfa')],
  { '2026-12':[['2026-12-12', 'Entrada', 10, 1200]] });
// El mismo producto en dos líneas: la anulación viene junta.
probar([factura(1, '2026-11-28', 1, '78', [linea(1, 10, 100, 0), linea(1, 5, 90, 0)], 0, anulada), factura(2, '2026-12-02', 1, '78', [linea(1, 10, 100, 0), linea(1, 5, 90, 0)], 0)],
  [entrada(1, 1, 10, '2026-11-28', 'Compra a Alfa · Fact. 78'), entrada(2, 1, 5, '2026-11-28', 'Compra a Alfa · Fact. 78'), entrada(3, 1, 10, '2026-12-02', 'Compra a Alfa · Fact. 78'),
    entrada(4, 1, 5, '2026-12-02', 'Compra a Alfa · Fact. 78'), salidaDe(5, 1, 15, '2026-12-02', 'Anulación de compra a Alfa · Fact. 78')],
  { '2026-11':[], '2026-12':[['2026-12-02', 'Entrada', 10, 1000], ['2026-12-02', 'Entrada', 5, 450]] });
// Dos compras iguales a la vista el mismo día, con distinto precio: cada renglón lleva el suyo.
probar([factura(1, '2026-12-03', 1, null, [linea(1, 2, 10, 0)], 0), factura(2, '2026-12-03', 1, null, [linea(1, 2, 12, 0)], 0)],
  [entrada(1, 1, 2, '2026-12-03', 'Compra a Alfa'), entrada(2, 1, 2, '2026-12-03', 'Compra a Alfa')],
  { '2026-12':[['2026-12-03', 'Entrada', 2, 20], ['2026-12-03', 'Entrada', 2, 24]] });
// Se corrigió una compra sin número después de renombrar al proveedor: la corrección no dice de quién era.
probar([factura(1, '2026-12-03', 2, null, [linea(1, 10, 100, 0)], 0), factura(2, '2026-12-09', 1, null, [linea(1, 10, 110, 0)], 0)],
  [entrada(1, 1, 10, '2026-12-03', 'Compra a BETA S.A'), entrada(2, 1, 10, '2026-12-09', 'Compra a Alfa'), salidaDe(3, 1, 10, '2026-12-03', 'Corrección de compra'),
    entrada(4, 1, 10, '2026-12-03', 'Compra a Beta, S.A.')],
  { '2026-12':[['2026-12-03', 'Entrada', 10, 1000], ['2026-12-09', 'Entrada', 10, 1100]] });
// Al proveedor se le cambió el nombre entre la compra y su anulación.
probar([factura(1, '2026-12-03', 2, '90', [linea(1, 4, 100, 0)], 0, anulada)],
  [entrada(1, 1, 4, '2026-12-03', 'Compra a BETA S.A · Fact. 90'), salidaDe(2, 1, 4, '2026-12-04', 'Anulación de compra a Beta, S.A. · Fact. 90')], { '2026-12':[] });
probar([factura(1, '2026-12-03', 2, null, [linea(1, 4, 100, 0)], 0, anulada), factura(2, '2026-12-05', 2, null, [linea(1, 4, 100, 0)], 0)],
  [entrada(1, 1, 4, '2026-12-03', 'Compra a BETA S.A'), entrada(2, 1, 4, '2026-12-05', 'Compra a BETA S.A'), salidaDe(3, 1, 4, '2026-12-06', 'Anulación de compra a Beta, S.A.')],
  { '2026-12':[['2026-12-05', 'Entrada', 4, 400]] });
// Si la anulación no llegó a sacar el producto, no se esconde solo un lado: descuadraría las unidades.
ctx.C.comp = [factura(1, '2026-12-03', 1, '91', [linea(1, 4, 100, 0)], 0, anulada)].map(ctx.fromCompra);
ctx.C.mov = [entrada(1, 1, 4, '2026-12-03', 'Compra a Alfa · Fact. 91')];
assert.deepEqual(renglones('2026-12'), [['2026-12-03', 'Entrada', 4, null]]);
assert.deepEqual(calcular('2026-12').compras.avisos, ['Entradas por compra sin monto, porque no hay una factura vigente con ese producto, fecha y cantidad:', '· P1 (Alfa · Fact. 91)']);
// Las clínicas también registran compras: la entrada vigente tampoco se pierde.
ctx.currentClinica.tipo = 'clinica';
ctx.C.comp = [factura(1, '2026-11-28', 1, '77', [linea(1, 10, 100, 0)], 0, anulada), factura(2, '2026-12-02', 1, '77', [linea(1, 10, 100, 0)], 0)].map(ctx.fromCompra);
ctx.C.mov = [entrada(1, 1, 10, '2026-11-28', 'Compra a Alfa · Fact. 77'), entrada(2, 1, 10, '2026-12-02', 'Compra a Alfa · Fact. 77'), salidaDe(3, 1, 10, '2026-12-02', 'Anulación de compra a Alfa · Fact. 77')];
assert.deepEqual([renglones('2026-11'), renglones('2026-12')], [[], [['2026-12-02', 'Entrada', 10, undefined]]]);
ctx.currentClinica.tipo = 'empresa_medica';

// 300 meses al azar (semilla fija): IVA por línea o solo en la factura, el mismo producto
// repetido, un proveedor renombrado, facturas sin número, repetidas, editadas y anuladas.
// Quedan siempre las entradas de las compras vigentes, cada una con lo que se pagó por su
// línea, y no sobra ningún aviso.
let semilla = 20261221;
const azar = n => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return Math.floor(semilla / 65536) % n; };
const dia = n => '2026-11-' + String(1 + azar(n)).padStart(2, '0');
const [invAntes, provAntes] = [ctx.C.inv, ctx.C.prov];
for(let caso = 0; caso < 300; caso++) {
  const antes = [1, 2, 3].map(id => 'Proveedor ' + id), renombrado = azar(4);
  ctx.C.prov = antes.map((nombre, i) => ({ id:i + 1, nombre:i === renombrado ? nombre + ', S.A.' : nombre }));
  const compras = [];
  let movs = [], idMov = 0;
  const texto = (c, nombre) => `Compra a ${nombre}${c.numero_factura ? ' · Fact. ' + c.numero_factura : ''}`;
  const guardar = (c, nombre) => {
    movs = movs.filter(m => m.compra !== c);
    c.compra_items.forEach(i => { i.id = ++idLinea; movs.push({ ...entrada(++idMov, i.inventario_id, i.cantidad, c.fecha, texto(c, nombre)), compra:c, item:i }); });
  };
  const registrar = (fecha, prov, numero, items, iva) => {
    const c = factura(compras.length + 1, fecha, prov, numero, items.map(i => ({ ...i })), iva);
    compras.push(c); guardar(c, antes[prov - 1]);
  };
  for(let n = 1 + azar(12); n > 0; n--) {
    const prov = 1 + azar(3), numero = azar(4) ? String(500 + azar(6)) : null, porLinea = azar(2) === 0;
    let gravado = 0, ivaAcumulado = 0;
    const items = Array.from({ length:1 + azar(5) }, () => {
      const cantidad = azar(5) ? 1 + azar(3) : (1 + azar(4000)) / 1000, costo = azar(50000) / 100, subtotal = Math.round(cantidad * costo * 100) / 100, grava = azar(2) === 0;
      if(grava) gravado += Math.round(subtotal * 100);
      const iva = grava ? Math.round(gravado * 15 / 100) - ivaAcumulado : 0;
      ivaAcumulado += iva;
      return { inventario_id:1 + azar(3), descripcion:'P', cantidad, costo_unitario:costo, subtotal, iva_pct:porLinea ? (grava ? 15 : 0) : null, iva:porLinea ? iva / 100 : null };
    });
    registrar(dia(4), prov, numero, items, ivaAcumulado / 100);
    if(!azar(3)) registrar(dia(7), prov, numero, items, ivaAcumulado / 100);   // se registró dos veces
  }
  // Al editar, las líneas y sus entradas se guardan otra vez, con el nombre actual del proveedor.
  for(const c of compras) if(!azar(4)) { if(azar(2)) c.fecha = dia(7); guardar(c, ctx.C.prov[c.proveedor_id - 1].nombre); }
  for(const c of compras) if(!azar(4)) {
    const porProducto = new Map(), nombre = (azar(2) ? ctx.C.prov[c.proveedor_id - 1].nombre : antes[c.proveedor_id - 1]);
    c.estado = 'anulada';
    c.compra_items.forEach(i => porProducto.set(i.inventario_id, (porProducto.get(i.inventario_id) || 0) + i.cantidad));
    porProducto.forEach((cantidad, inv) => movs.push(salidaDe(++idMov, inv, cantidad, '2026-11-28', 'Anulación de c' + texto(c, nombre).slice(1))));
  }
  ctx.C.mov = movs;
  ctx.C.comp = compras.map(ctx.fromCompra);
  const d = calcular(), vivas = movs.filter(m => m.compra && m.compra.estado !== 'anulada');
  assert.equal(Math.round(d.compras.total * 100), compras.reduce((s, c) => s + (c.estado === 'anulada' ? 0 : Math.round(c.total * 100)), 0), 'caso ' + caso);
  assert.deepEqual(d.compras.avisos, [], 'caso ' + caso);
  // Dos renglones de igual fecha, producto, cantidad, proveedor (con su nombre de antes o el de ahora) y factura son intercambiables.
  const monto = m => {
    const { iva, subtotal } = m.item;
    return Math.round((iva != null ? subtotal + iva : ctx._totalesLineasCompra(ctx.fromCompra(m.compra))[m.compra.compra_items.indexOf(m.item)]) * 100);
  };
  const lista = filas => filas.map(f => f.join('|').replace(', S.A.', '')).sort();
  assert.deepEqual(lista(d.movimientos.map(m => [m.fecha, m.tipo, m.producto, m.cantidad, m.motivo, Math.round(m.comprado * 100)])),
    lista(vivas.map(m => [m.fecha, 'Entrada', 'P' + m.invId, m.cantidad, m.motivo, monto(m)])), 'caso ' + caso);
}
[ctx.C.inv, ctx.C.prov, ctx.C.comp, ctx.C.mov] = [invAntes, provAntes, comprasCompletas, movimientosCompletos];

// Si las compras no se pudieron leer no se inventa un C$ 0.00.
ctx._comprasDisponibles = false;
const sinLeer = calcular();
ctx._comprasDisponibles = true;
assert.equal(sinLeer.compras, null);
assert.ok(sinLeer.notas.some(n => /Falta el total comprado/.test(n)) && sinLeer.movimientos.every(m => !('comprado' in m)));
assert.ok(!sinLeer.movimientos.some(m => /^Anulación/.test(m.motivo)), 'Aun así las anulaciones se apartan por su texto');
// La app carga todas las compras, no las 500 últimas: el total de un mes viejo sale completo.
assert.match(source, /consultarPaginas\(\(\) => sb\.from\('compras'\)\.select\('\*, compra_items\(\*\), compra_pagos\(\*\)'\)/);

// Botón en Inventario → Reportes, con su mes.
assert.match(html, /id="ctrl-inv-mes"/);
assert.match(html, /onclick="exportarControlInventarioExcel\(\)"/);
console.log('OK: control de inventario en Excel — saldos del mes, costo y venta, categorías, fórmulas, pendientes, movimientos y total comprado.');
