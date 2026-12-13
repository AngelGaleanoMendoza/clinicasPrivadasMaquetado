// Correcciones de la revisión de bugs: cálculos de fechas, dosis, escape de
// textos y restauración del respaldo. Funciones puras, sin navegador.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'js/app.js'), 'utf8');

function extraer(name) {
  const start = source.search(new RegExp('^(async )?function ' + name + '\\(', 'm'));
  assert(start >= 0, 'No se encontró ' + name);
  const primera = source.slice(start, source.indexOf('\n', start));
  let abiertas = 0;
  for (const ch of primera) { if (ch === '{') abiertas++; else if (ch === '}') abiertas--; }
  if (abiertas === 0 && primera.includes('{')) return primera;
  return source.slice(start, source.indexOf('\n}', start) + 2);
}

const ctx = {DOSIS_UNIDADES:['tableta(s)','cápsula(s)','mg','ml'], C:{ventas:[]}};
vm.createContext(ctx);
const lineaConst = name => { const m = new RegExp('^const ' + name + ' = .*$', 'm').exec(source); assert(m, 'No se encontró ' + name); return m[0]; };
vm.runInContext(['fechaLocal','escAttr','_jsArg','_getEdadNum','calcEdad','_mismoDiaOtroMes','_lunesSemanaISO','_fechaAlertaVenc',
  'parseDosisStr','_siguienteNumeroVenta','_agregarFilasBackup','_tablasDesdeBackupV2','_agruparMuestrasLaboratorio','_resumenLaboratorioPDF'].map(extraer).join('\n')
  + '\n' + lineaConst('_partesNumeroVenta') + '\nconst _sanitizarUsuarioBackup = u => u;', ctx);
const f = ctx;

// Semana ISO: la semana 1 contiene el 4 de enero.
assert.equal(f.fechaLocal(f._lunesSemanaISO(2027, 1)), '2027-01-04', '2027 empieza en viernes');
assert.equal(f.fechaLocal(f._lunesSemanaISO(2026, 1)), '2025-12-29');
assert.equal(f.fechaLocal(f._lunesSemanaISO(2028, 10)), '2028-03-06');

// Flechas del calendario: sin saltarse febrero.
assert.equal(f._mismoDiaOtroMes('2026-01-31', 1), '2026-02-28');
assert.equal(f._mismoDiaOtroMes('2028-01-31', 1), '2028-02-29');
assert.equal(f._mismoDiaOtroMes('2026-05-31', 1), '2026-06-30');
assert.equal(f._mismoDiaOtroMes('2026-03-15', -1), '2026-02-15');
assert.equal(f._mismoDiaOtroMes('2026-01-10', -1), '2025-12-10');

// Alerta de vencimiento: en hora local y sin desbordar el mes.
assert.equal(f._fechaAlertaVenc('2026-05-01', 1), '2026-04-01');
assert.equal(f._fechaAlertaVenc('2026-03-31', 1), '2026-02-28');
assert.equal(f._fechaAlertaVenc('2026-08-31', 6), '2026-02-28');

// Edad: el día del cumpleaños, no el anterior.
const hoyD = new Date(), iso = d => f.fechaLocal(d);
const cumpleHoy = new Date(hoyD.getFullYear() - 30, hoyD.getMonth(), hoyD.getDate());
const cumpleManana = new Date(hoyD.getFullYear() - 30, hoyD.getMonth(), hoyD.getDate() + 1);
assert.equal(f._getEdadNum(iso(cumpleHoy)), 30, 'Cumple hoy: ya tiene 30');
assert.equal(f._getEdadNum(iso(cumpleManana)), 29, 'Cumple mañana: todavía 29');
assert.equal(f.calcEdad(null), '—');

// Dosis por peso: nunca se toma como dosis total.
assert.deepEqual({...f.parseDosisStr('50 mg/kg')}, {qty:'', unit:'mg'});
assert.deepEqual({...f.parseDosisStr('10-15mg/kg cada 6h')}, {qty:'', unit:'mg'});
assert.deepEqual({...f.parseDosisStr('500 mg')}, {qty:'500', unit:'mg'});
assert.deepEqual({...f.parseDosisStr('1 tableta')}, {qty:'1', unit:'tableta(s)'});

// Escape: el 0 no desaparece y un nombre con comillas no rompe ni inyecta en un onclick.
assert.equal(f.escAttr(0), '0');
assert.equal(f.escAttr('<img onerror=x>'), '&lt;img onerror=x&gt;');
const decodificar = s => s.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
for (const nombre of ["O'Malley", 'x\');alert(1);(\'', 'Dr. "Juan" \\ Pérez']) {
  const js = decodificar(f._jsArg(nombre));   // lo que el navegador ejecuta tras decodificar el atributo
  assert.equal(JSON.parse(js), nombre, 'El argumento llega intacto: ' + nombre);
}

// Número de venta: los saldos importados (SI-…) no mueven la secuencia V-.
ctx.C.ventas = [{numero:'V-000004'}, {numero:'SI-F-2025-889'}, {numero:'V-000010'}];
assert.equal(f._siguienteNumeroVenta(), 'V-000011');
assert.equal(f._siguienteNumeroVenta([]), 'V-000001', 'Sin ventas empieza en V-000001');
// La numeración que se continúa es la de la última factura registrada, con su formato.
assert.equal(f._siguienteNumeroVenta([{id:1,numero:'V-000003'},{id:2,numero:'001234'}]), '001235');
assert.equal(f._siguienteNumeroVenta([{id:5,numero:'FAC-2026-0099'},{id:2,numero:'FAC-2026-0457'},{id:3,numero:'SI-0990'}]), 'FAC-2026-0458');
assert.equal(f._siguienteNumeroVenta([{id:1,numero:'0998'},{id:2,numero:'0999'}]), '1000', 'Al pasar de 9999 crece el ancho');
assert.equal(f._siguienteNumeroVenta([{id:1,numero:'A-7'},{id:2,numero:'A-8'}], ['A-9']), 'A-10', 'Salta los números ya tomados');
assert.equal(f._siguienteNumeroVenta([{id:9,numero:'SI-77',saldoInicial:true}]), 'V-000001');
assert.equal(f._siguienteNumeroVenta([{id:1,numero:'12345678901234567890'}]), '12345678901234567891', 'Números largos sin perder precisión');

// Respaldo: compras, ventas, lotes, proveedores y clientes se restauran con sus líneas y pagos.
const t = f._tablasDesdeBackupV2({datosClinica:{
  proveedores:[{id:1,nombre:'P'}], clientesComerciales:[{id:2,nombre:'C'}], lotesInventario:[{id:3,lote:'L'}],
  compras:[{id:4,compra_items:[{id:5}],compra_pagos:[{id:6}]}],
  ventas:[{id:7,numero:'V-000001',venta_items:[{id:8}],venta_cobros:[{id:9},{id:10}]}]
}});
assert.deepEqual(Object.fromEntries(['proveedores','clientes_comerciales','inventario_lotes','compras','compra_items','compra_pagos','ventas','venta_items','venta_cobros']
  .map(k => [k, JSON.parse(JSON.stringify((t[k]||[]).map(r => r.id)))])),
  {proveedores:[1],clientes_comerciales:[2],inventario_lotes:[3],compras:[4],compra_items:[5],compra_pagos:[6],ventas:[7],venta_items:[8],venta_cobros:[9,10]});
assert.equal('compra_items' in t.compras[0], false, 'La compra se guarda sin sus líneas anidadas');
const orden = /const orden=\[([^\]]+)\]/.exec(source)[1];
const pos = n => orden.indexOf(`'${n}'`);
for (const [antes, despues] of [['proveedores','compras'],['compras','compra_items'],['compras','inventario_lotes'],['inventario_lotes','venta_items'],['clientes_comerciales','ventas'],['ventas','venta_cobros']])
  assert(pos(antes) >= 0 && pos(antes) < pos(despues), `${antes} se restaura antes que ${despues}`);

const visitas = [{id:7,fecha:'2026-12-01'}, {id:8,fecha:'2026-12-01'}];
const peticiones = [7,8].map(id=>({id,cita_id:id,paciente_id:3,fecha_solicitud:'2026-12-01',tipo_examen:'Hemograma'}));
const muestra = {id:5,solicitud_id:8,fecha_muestra:'2026-12-02',tipo_muestra:'Sangre'};
const laboratorio = f._agruparMuestrasLaboratorio(peticiones,[muestra]);
const resumen = f._resumenLaboratorioPDF(laboratorio,visitas);
assert.match(resumen[0].visita,/#8/);
assert.match(resumen[0].muestras,/2026-12-02 · Sangre/);
assert.match(resumen[1].visita,/#7/);
assert.match(resumen[1].muestras,/Sin muestra/);
const restaurado = f._tablasDesdeBackupV2({pacientes:[{paciente:{id:3},citas:visitas,laboratorio}]});
assert.deepEqual(JSON.parse(JSON.stringify(restaurado.laboratorio_solicitudes)),peticiones);
assert.deepEqual(JSON.parse(JSON.stringify(restaurado.laboratorio_muestras)),[muestra]);
for (const [antes, despues] of [['citas','laboratorio_solicitudes'],['laboratorio_solicitudes','laboratorio_muestras'],['laboratorio_solicitudes','factura_items']])
  assert(pos(antes) >= 0 && pos(antes) < pos(despues));

console.log('OK: semana ISO, meses del calendario, alerta de vencimiento, edad, dosis por peso, escape de textos, numeración de ventas y restauración del respaldo.');
