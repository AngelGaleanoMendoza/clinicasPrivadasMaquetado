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
assert.deepEqual(datos.filas, [
  {fila:4,nombre:'Producto A',unidad:'caja',existencia:2,conteo:0,costo:12.125,valor:24.25,nota:'Revisar salida',pendiente:false},
  {fila:5,nombre:'Producto B',unidad:'unidad',existencia:1,conteo:null,costo:null,valor:null,nota:'Revisar',pendiente:true},
  {fila:6,nombre:'Producto A',unidad:'unidad',existencia:3398,conteo:3398,costo:0,valor:0,nota:'',pendiente:false}
]);
assert.equal(leer(libro([dato],['A4'],'Inventario físico al 1/7/2029'),XLSX).fecha,'2029-07-01');
assert.equal(leer(libro([dato.slice(0,5)]),XLSX).filas[0].conteo,null);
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
