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
console.log('OK · Conteo físico desde .xlsx, marcas, fecha, cantidades y unidades.');
