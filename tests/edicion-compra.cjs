// node tests/edicion-compra.cjs
// Ejecuta la edición real contra un registro de escrituras en memoria.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const app = fs.readFileSync(path.join(__dirname, '..', 'js/app.js'), 'utf8');
const funcion = nombre => {
  const inicio = app.indexOf('function ' + nombre + '(');
  assert.ok(inicio >= 0, nombre);
  return app.slice(inicio, app.indexOf('\n}', inicio) + 2);
};
const fuente = [
  app.match(/^const _r[24] = .+$/gm).join('\n'),
  funcion('_consumoLoteCompra'), funcion('_costoPromedio'),
  app.slice(app.indexOf('const _motivoCompra ='), app.indexOf('// ── Reportes de compras (PDF)'))
].join('\n');

function escenario(stock = 4, conLote = true) {
  const fecha = '2026-11-01', proveedor = 'Proveedor', numero = 'A-7';
  const producto = {id:1, stock, costo:5, nombre:'Guantes', unidad:'caja'};
  const original = {id:7, invId:1, cantidad:10, costo:5, descripcion:'Guantes', loteId:conLote ? 15 : null};
  const compra = {id:3, proveedorId:2, numeroFactura:numero, fecha, items:[original], condicion:'credito', pagos:[]};
  const lote = {id:15, invId:1, compraId:3, lote:'L01', proveedorId:2, fecha, inicial:10, disponible:stock, costo:5};
  const C = {inv:[producto], comp:[compra], ventas:[], lotes:conLote ? [lote] : [],
    mov:[{id:21, invId:1, tipo:'entrada', motivo:'Compra a Proveedor · Fact. A-7', cantidad:10, fecha},
      {id:22, invId:1, tipo:'salida', motivo:'Venta', cantidad:10-stock, fecha:'2026-11-02'}]};
  const escrituras = [], avisos = [];
  const sb = {from(tabla) {
    const q = {tabla, filtros:{}};
    const consulta = {
      eq(k, v) { q.filtros[k] = v; return consulta; },
      in(k, v) { return consulta.eq(k,v); },
      select() { return consulta; }, single() { return consulta; },
      then(ok) { escrituras.push(structuredClone(q)); ok({error:null}); }
    };
    for(const op of ['update','insert','delete']) consulta[op] = datos => { Object.assign(q, {op,datos}); return consulta; };
    return consulta;
  }};
  const noop = () => {};
  const ctx = vm.createContext({C, sb, _compraEditando:compra, currentClinicaId:9, document:{getElementById:() => ({disabled:false})},
    _comprasConLotes:() => conLote, _nombreProveedor:() => proveedor, _cierreAprobadoDesde:noop,
    _tieneRetencionesCompra:noop, _esquemaIvaProductos:noop, _cant:String, fmtC:String, escAttr:String,
    setLoading:noop, closeModal:noop, loadAll:noop, renderInventario:noop, toast:(mensaje,tipo) => avisos.push([tipo,mensaje])});
  vm.runInContext(fuente, ctx);
  const guardar = async (cantidad=10, costo=5) => {
    const total = cantidad * costo;
    const linea = {...original, cantidad, costo, itemId:7, invOriginal:1, loteOriginal:'L01', lote:'L01'};
    await ctx._guardarEdicionCompra(compra, {proveedorId:2, proveedor, fecha, numero, credito:true,
      lineas:[linea], montos:{subtotal:total, total, detalle:new Map([[7, {subtotal:total}]])}, neto:total});
    return avisos.at(-1);
  };
  return {C, lote, guardar, escrituras, de:tabla => escrituras.filter(x => x.tabla === tabla), saldo:ctx._saldoEdicionCompra};
}

test('guardar otra vez tras una salida parcial o total no repone el producto ni duplica el kárdex', async () => {
  for(const stock of [4,0]) for(const conLote of [true,false]) {
    const e = escenario(stock, conLote);
    assert.equal((await e.guardar())[0], 'success');
    assert.deepEqual(e.escrituras.filter(x => x.tabla.startsWith('inventario')), []);
  }
});

test('aumento y reducción conservan las seis unidades ya vendidas', async () => {
  for(const [cantidad, saldo] of [[12,6],[8,2],[6,0],[10.375,4.375]]) {
    const e = escenario();
    assert.equal((await e.guardar(cantidad))[0], 'success');
    assert.equal(e.de('inventario_lotes')[0].datos.cantidad_disponible, saldo);
    assert.deepEqual(e.de('inventario')[0].datos, {stock_actual:saldo, costo_unitario:5});
    const mov = e.de('inventario_movimientos');
    assert.deepEqual(mov.map(m => m.op), ['delete','insert']);
    assert.equal(mov[0].filtros.id, 21);
    assert.deepEqual(mov[1].datos.map(x => [x.tipo,x.cantidad]), [['entrada',cantidad]]);
  }
});

test('cambio de costo mantiene la existencia y los movimientos', async () => {
  const e = escenario();
  assert.equal((await e.guardar(10,7))[0], 'success');
  assert.deepEqual(e.de('inventario')[0].datos, {stock_actual:4, costo_unitario:7});
  assert.equal(e.de('inventario_lotes')[0].datos.cantidad_disponible, undefined);
  assert.deepEqual(e.de('inventario_movimientos'), []);
});

test('una edición conserva la valoración física salvo si cambia el costo de compra', async () => {
  for(const [cantidad, costo] of [[10,5],[12,5],[10,7]]) {
    const e = escenario();
    e.C.inv[0].costo = 9.0143;
    Object.assign(e.lote,{costoOriginal:5,costo:9.0143});
    assert.equal((await e.guardar(cantidad,costo))[0], 'success');
    const lote = e.de('inventario_lotes')[0]?.datos;
    const ficha = e.de('inventario')[0]?.datos;
    if(cantidad===10 && costo===5) {
      assert.equal(lote,undefined);
      assert.equal(ficha,undefined);
    } else {
      assert.equal(lote.costo_conciliado,costo===5 ? undefined : null);
      assert.equal(ficha.costo_unitario,costo===5 ? 9.0143 : costo);
    }
  }
});

test('líneas repetidas valoran lo disponible sin revivir el lote agotado', () => {
  const e = escenario(0);
  e.C.lotes.push({id:16, inicial:5, disponible:4});
  const antes = [{loteId:15,cantidad:10,costo:5},{loteId:16,cantidad:5,costo:9}];
  const despues = [{...antes[0],cantidad:12},{...antes[1],cantidad:4}];
  assert.deepEqual({...e.saldo({stock:4,costo:9},antes,despues)}, {stock:5,costo:7.4});
  assert.equal(e.saldo({stock:4,costo:null},antes,antes).costo, null);
});

test('reponer con otra compra no vuelve a valorar lo que salió del lote original', () => {
  const e = escenario(4);
  e.C.lotes.push({id:16,invId:1,inicial:20,disponible:20,costo:10});
  const anterior = {loteId:15,cantidad:10,costo:5};
  // Quedan 4 a 5, más 20 a 10 de otra compra. La edición deja 5 a 7 y las otras 20 a 10.
  assert.deepEqual({...e.saldo({id:1,stock:24,costo:9.1667},[anterior],[{...anterior,cantidad:11,costo:7}])},
    {stock:25,costo:9.4});
});

test('no se escribe si faltan existencias o la ficha ya cambió', async () => {
  for(const [preparar, mensaje] of [
    [e => {e.C.mov.shift();}, /entrada original/],
    [e => {e.C.lotes.length = 0;}, /lote/],
    [e => {e.C.comp[0] = {...e.C.comp[0], estado:'anulada'};}, /cambió/],
    [e => {e.C.inv[0].stock = 1;}, /cantidad no puede bajar/],
    [e => {e.lote.disponible = 1;}, /cantidad no puede bajar/]
  ]) {
    const e = escenario();
    preparar(e);
    const [tipo, texto] = await e.guardar(8);
    assert.equal(tipo, 'error');
    assert.match(texto, mensaje);
    assert.deepEqual(e.escrituras, []);
  }
});

test('evita redondeos inconsistentes entre lotes y existencia', async () => {
  const e = escenario();
  assert.match((await e.guardar(8.0001))[1], /tres decimales/);
  assert.deepEqual(e.escrituras, []);
});
