const assert = require('node:assert/strict');
const XLSX = require('../js/vendor/xlsx-0.20.3.full.min.js');
const {leer} = require('../js/conteo-fisico-parser.js');

const {libro}=require('./fixtures/conteo.cjs');
const dato = ['Producto A','General','2 caja',12.125,24.25,0,99,120,null,null,'Revisar salida'];

const datos = leer(libro([
  dato,
  ['Producto B','General','1 unidad','—','Pendiente',null,null,null,null,null,'Revisar'],
  ['Producto A','General','3,398 unidad',0,0,3398],
  ['Sin resaltar','General','0 caja',3,0,1],
  ['Solo nota resaltada','General','2 caja',3,6,0,null,null,null,null,'Retirar'],
  ['TOTAL COSTO',null,null,null,30.25]
], ['A4','C5','F6','K8','A9']), XLSX);
assert.equal(datos.fecha, '2028-02-29');
assert.equal(datos.fechaHoja, null);
assert.deepEqual(datos.filas, [
  {fila:4,nombre:'Producto A',unidad:'caja',existencia:2,conteo:0,costo:12.125,valor:24.25,nota:'Revisar salida',pendiente:false},
  {fila:5,nombre:'Producto B',unidad:'unidad',existencia:1,conteo:null,costo:null,valor:null,nota:'Revisar',pendiente:true},
  {fila:6,nombre:'Producto A',unidad:'unidad',existencia:3398,conteo:3398,costo:0,valor:0,nota:'',pendiente:false}
]);
assert.equal(leer(libro([dato],['A4'],'Inventario físico al 1/7/2029'),XLSX).fecha,'2029-07-01');
assert.equal(leer(libro([dato.slice(0,5)]),XLSX).filas[0].conteo,null);
const corte = leer(libro([
  ['Guantes','General','35.5 par',10.35,367.425,0,-35.5],
  ['Hilo','General','34 unidad',18.9824,645.4015999999999,14],
  ['Recolector','General','3,398 unidad',3.9175,13311.664999999999,3300],
  ['Sonda','General','21 unidad',9.0143,189.30030000000002,6],
  ['Fracción','General','0.001 litro',0.0001,0.0000001,0.001],
  ['Jeringa','General','1 caja',431.25,431.25,null,null,null,null,0]
],['A4','A5','A6','C7','F8','A9'],'Inventario físico al 31 de diciembre 2026','30-12-2026'),XLSX);
assert.equal(corte.fecha,'2026-12-31');
assert.equal(corte.fechaHoja,'2026-12-30');
assert.deepEqual(corte.filas.map(f=>f.valor),[367.425,645.4016,13311.665,189.3003,0.0000001,431.25]);
assert.deepEqual(corte.filas.map(f=>f.conteo),[0,14,3300,6,0.001,null]);
assert.equal(corte.filas[5].pendiente,false);
assert.throws(()=>leer(libro([
  ['Uno','General','2 caja',-1,-2,0.0001],
  ['Dos','General','1 caja',1.00001,1.00000001,-2]
],['A4','A5']),XLSX),/Fila 4.*D4.*negativo.*E4.*negativo.*F4.*3 decimales\.\nFila 5.*D5.*4 decimales.*E5.*7 decimales.*F5.*negativo/);
assert.throws(() => leer(libro([dato,dato],['A4','A5']),XLSX),/Fila 5.*fila 4/);
assert.throws(() => leer(libro([dato],[]),XLSX),/amarillo/);
assert.throws(() => leer(libro([dato],['A4'],'Inventario físico al 29/02/2027'),XLSX),/fecha/);
assert.throws(() => leer(libro([dato],['A4'],'Archivo sin corte'),XLSX),/fecha/);
assert.throws(() => leer(Buffer.from('Producto,Existencia'),XLSX),/xlsx/);
for (const [col,v] of [[0,''],[2,'2'],[2,'-1 caja'],[3,'error'],[4,'USD 7'],[5,-1],[5,0.0001],[5,'1,234'],[5,true]]) {
  const fila = [...dato];
  fila[col] = v;
  assert.throws(() => leer(libro([fila],['C4']), XLSX),/Fila 4/);
}

const integral = libro([
  ['Guantes','General','35.5 par',10.35,367.43,35.5,null,35.5,10.35,367.425,null,10.35],
  ['Hilo','General','34 unidad',18.9824,645.4016,14,null,14,18.9824,265.7536,null,18.9824],
  ['Sonda','General','21 unidad',9.0143,189.3003,6,null,6,9.0143,54.085800000000006,null,9.0143],
  ['Agotado','General','0 caja',12,0,null,null,null,12,0,null,12],
  ['Jeringa','General','1 caja',431.25,431.25,0,null,0,431.25,0,null,431.25],
  ['Muestra','General','2 unidad',0,0,0,null,0,0,0,null,0],
  [null,null,null,null,1633.4119,null,null,null,null,{t:'n',v:687.2644,f:'SUM(J4:J9)'}]
],['A4','C8','F9']);

function leerIntegral(cambiar=()=>{}) {
  return leer(integral,{...XLSX,read(...args) {
    const wb=XLSX.read(...args), hoja=wb.Sheets[wb.SheetNames[0]];
    hoja.L3={t:'s',v:'Costo a conciliar'};
    cambiar(hoja);
    return wb;
  }});
}
const completo=leerIntegral();
assert.equal(completo.valoracion,true);
assert.deepEqual(completo.filas.map(f=>f.marcada),[true,false,false,false,true,true]);
assert.deepEqual(completo.filas.map(f=>f.costo_excel),[10.35,18.9824,9.0143,12,431.25,null]);
assert.deepEqual(completo.filas.map(f=>f.valor_excel),[367.425,265.7536,54.0858,0,0,0]);
assert.deepEqual(completo.filas.map(f=>f.conteo),[35.5,14,6,null,0,0]);
assert.deepEqual(completo.filas.map(f=>f.solo_referencia),[false,false,false,true,false,false]);
assert.equal(leerIntegral(h=>h.J10.v=687.26).filas.length,6);
assert.equal(leerIntegral(h=>h.J10.v=687.264400000001).filas.length,6);
assert.equal(leerIntegral(h=>h.A10={t:'s',v:'Totales'}).filas.length,6);
for (const [cambiar,error] of [
  [h=>h.L3.v='Costo equivocado',/L3/],
  [h=>delete h.L3,/L3/],
  [h=>h['!rows']=[,,,,{hidden:true}],/Fila 5.*oculta/],
  [h=>h['!cols']=[,,,,,{hidden:true}],/columnas/],
  [h=>delete h.F8,/Fila 8.*F8/],
  [h=>h.F8={t:'s',v:' '},/F8/],
  [h=>h.F8.v=-1,/F8.*negativo/],
  [h=>h.H5.v=13,/H5/],
  [h=>h.H7={t:'n',v:1},/H7/],
  [h=>h.I5.v=18.98,/I5/],
  [h=>h.D6.v=9.01,/D6/],
  [h=>h.L6.v=9.01,/L6/],
  [h=>h.L5.v=-1,/L5.*negativo/],
  [h=>h.H9.v=h.F9.v=1,/positivos/],
  [h=>h.J4.v=367.43,/J4/],
  [h=>h.J8.v=431.25,/J8/],
  [h=>h.J10.v=687.27,/J10/],
  [h=>delete h.J10,/J10/],
  [h=>h.J10={t:'e',v:23},/celda/],
  [h=>h.A10={t:'s',v:'Producto oculto'},/sin producto/]
]) assert.throws(()=>leerIntegral(cambiar),error);
console.log('OK · Conteo físico desde .xlsx, marcas, fecha, cantidades y unidades.');
