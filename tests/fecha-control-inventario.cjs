// Cambiar la fecha de una carga de inventario (migracion_fecha_control_inventario.sql)
// en PostgreSQL real (PGlite). Caso de Medicsa: la apertura se subió con fecha 30 de
// noviembre y debía ser el 1 de noviembre. Necesita PGLITE_MODULE y PLAYWRIGHT_MODULE.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {crearBase} = require('./importar-excel.cjs');

(async () => {
  const db = await crearBase();
  const sql = file => fs.readFileSync(path.join(__dirname,'..',file),'utf8');
  const valor = async (query,params=[]) => (await db.query(query,params)).rows[0].r;
  const importar = (modo,fecha,bodega,filas,confirmar=false,revision=null) =>
    valor('SELECT importar_control_inventario(10,$1,$2,$3,$4,$5,$6) r',[fecha,bodega,modo,JSON.stringify(filas),confirmar,revision]);
  const guardar = async (modo,fecha,bodega,filas) => {
    const previa = await importar(modo,fecha,bodega,filas);
    const r = await importar(modo,fecha,bodega,filas,true,previa.revision);
    assert.ok(r.lote, 'La carga se guarda');
    return r.lote;
  };
  const fila = (n,nombre,sku,actual,costo) => ({archivo:'Inventario inicial.xlsx',hoja:'Principal',fila:n,
    datos:{nombre,sku,unidad:'caja',categoria:'Insumos',inicial:actual,entradas:0,salidas:0,actual,costo,costo_total:actual*costo}});
  const cambiar = (control,fecha,motivo='La apertura es del 1 de noviembre') =>
    valor('SELECT cambiar_fecha_control_inventario(10,$1,$2,$3) r',[control,fecha,motivo]);
  const comoSuper = async fn => { await db.exec('RESET ROLE'); try { return await fn(); } finally { await db.exec('SET ROLE authenticated'); } };
  const fechasDe = control => comoSuper(async () => ({
    control:await valor('SELECT fecha::text r FROM controles_inventario WHERE id=$1',[control]),
    movimientos:(await db.query("SELECT DISTINCT fecha::text f FROM inventario_movimientos WHERE motivo LIKE 'Excel · Apertura%' ORDER BY 1")).rows.map(x=>x.f),
    lotes:(await db.query("SELECT DISTINCT fecha_ingreso::text f FROM inventario_lotes WHERE lote LIKE 'Apertura%' ORDER BY 1")).rows.map(x=>x.f)
  }));

  await db.exec(`CREATE TABLE compra_items(id bigserial,compra_id bigint,clinica_id bigint,inventario_id bigint,descripcion text,cantidad numeric,costo_unitario numeric,subtotal numeric);
    CREATE TABLE inventario_lotes(id bigserial,clinica_id bigint,inventario_id bigint,lote text,fecha_ingreso date,cantidad_inicial numeric,cantidad_disponible numeric,costo_unitario numeric);
    ALTER TABLE venta_items ADD COLUMN inventario_id bigint, ADD COLUMN lote text, ADD COLUMN lote_id bigint;
    INSERT INTO profiles VALUES ('c0000000-0000-0000-0000-000000000004','bodega@example.com',10,'Bodega','farmaceutico','["inventario"]');`);
  await db.exec(sql('migracion_libro_contable.sql'));
  await db.exec(sql('migracion_informe_maestro.sql'));
  const migracion = sql('migracion_fecha_control_inventario.sql');
  for(let i = 0; i < 2; i++) assert.equal((await db.exec(migracion)).at(-1).rows[0].cambio_de_fecha_listo, true, 'La migración se puede repetir');
  await db.exec("SET ROLE authenticated; SET test.uid='c0000000-0000-0000-0000-000000000003'");

  // La apertura se subió con fecha 30 de noviembre.
  const apertura = await guardar('apertura','2026-11-30','Principal',[fila(3,'Gasas','G1',10,2),fila(4,'Vendas','V1',5,3)]);
  assert.deepEqual(await fechasDe(apertura),{control:'2026-11-30',movimientos:['2026-11-30'],lotes:['2026-11-30']});

  // Validaciones antes de cambiar nada.
  await assert.rejects(cambiar(apertura,'2026-11-15'),/primer día del mes o con el último día del mes anterior/);
  await assert.rejects(cambiar(apertura,'2026-11-01',' '),/motivo del cambio/);
  await assert.rejects(cambiar(apertura,'2031-01-01'),/demasiado adelante/);
  await db.exec("SET test.uid='c0000000-0000-0000-0000-000000000004'");
  await assert.rejects(cambiar(apertura,'2026-11-01'),/Solo un administrador de la empresa/);
  await db.exec("SET test.uid='c0000000-0000-0000-0000-000000000001'");
  await assert.rejects(cambiar(apertura,'2026-11-01'),/permisos de la empresa/);
  await db.exec("SET test.uid='c0000000-0000-0000-0000-000000000003'");
  assert.equal((await fechasDe(apertura)).control,'2026-11-30','Un intento rechazado no cambia nada');

  // Al 1 de noviembre: la carga, su movimiento de existencia inicial y sus lotes.
  const r = await cambiar(apertura,'2026-11-01');
  assert.deepEqual([r.fecha_anterior,r.fecha,r.movimientos,r.lotes,r.productos],['2026-11-30','2026-11-01',2,2,2]);
  assert.deepEqual(await fechasDe(apertura),{control:'2026-11-01',movimientos:['2026-11-01'],lotes:['2026-11-01']});
  const registro = await comoSuper(() => valor('SELECT cambios_fecha r FROM controles_inventario WHERE id=$1',[apertura]));
  assert.deepEqual(registro.map(x=>[x.de,x.a,x.motivo]),[['2026-11-30','2026-11-01','La apertura es del 1 de noviembre']]);
  assert.equal(registro[0].por,'c0000000-0000-0000-0000-000000000003');
  assert.equal((await cambiar(apertura,'2026-11-01')).movimientos,0,'Repetir la misma fecha no hace nada');
  // También al último día del mes anterior.
  assert.equal((await cambiar(apertura,'2026-10-31')).lotes,2);
  await cambiar(apertura,'2026-11-01');

  // Después del cambio se sigue pudiendo anular (la copia de seguridad sigue valiendo).
  await db.exec('BEGIN');
  const anulada = await valor('SELECT anular_control_inventario(10,$1,$2) r',[apertura,'Prueba de anulación']);
  assert.equal(anulada.anulado,true);
  await db.exec('ROLLBACK');

  // Con una venta del 4 de noviembre, la apertura ya no puede pasar al 30.
  const gasas = await comoSuper(() => valor("SELECT id r FROM inventario WHERE nombre='Gasas'"));
  await comoSuper(() => db.query("INSERT INTO inventario_movimientos(clinica_id,inventario_id,tipo,cantidad,motivo,fecha) VALUES(10,$1,'salida',2,'Venta F-1 · Cliente','2026-11-04')",[gasas]));
  await assert.rejects(cambiar(apertura,'2026-11-30'),/Hay salidas de Gasas antes del 30\/11\/2026/);
  await comoSuper(() => db.query("DELETE FROM inventario_movimientos WHERE motivo='Venta F-1 · Cliente'"));
  // Un lote vendido antes de la nueva fecha tampoco.
  const loteVendas = await comoSuper(() => valor("SELECT l.id r FROM inventario_lotes l JOIN inventario i ON i.id=l.inventario_id WHERE i.nombre='Vendas'"));
  await comoSuper(() => db.query(`WITH v AS (INSERT INTO ventas(clinica_id,numero,fecha,estado) VALUES(10,'F-2','2026-11-10','registrada') RETURNING id)
    INSERT INTO venta_items(venta_id,clinica_id,descripcion,cantidad,lote_id) SELECT id,10,'Vendas',1,$1 FROM v`,[loteVendas]));
  await assert.rejects(cambiar(apertura,'2026-11-30'),/Un lote de Vendas se vendió antes del 30\/11\/2026/);
  // Anulada la venta, sí.
  await comoSuper(() => db.query("UPDATE ventas SET estado='anulada' WHERE numero='F-2'"));
  await db.exec('BEGIN');
  assert.equal((await cambiar(apertura,'2026-11-30')).fecha,'2026-11-30');
  await db.exec('ROLLBACK');

  // Orden de la bodega: con un conteo del 30 de noviembre la apertura no lo puede pasar.
  const conteo = await guardar('cierre','2026-11-30','Principal',[fila(3,'Gasas','G1',10,2),fila(4,'Vendas','V1',5,3)]);
  await assert.rejects(cambiar(apertura,'2026-12-01'),/tiene un conteo del 30\/11\/2026: la apertura debe quedar antes/);
  await assert.rejects(cambiar(conteo,'2026-10-31'),/La apertura de la bodega Principal es del 01\/11\/2026/);
  await assert.rejects(cambiar(conteo,'2026-11-15'),/último día del mes/);
  assert.equal((await cambiar(conteo,'2026-12-31')).fecha,'2026-12-31','El conteo de cierre también se puede mover');

  // Un cierre aprobado protege su período.
  await comoSuper(() => db.query("INSERT INTO cierres_maestro(clinica_id,mes,fuentes,aprobado_por) VALUES(10,'2026-11-01','{}','c0000000-0000-0000-0000-000000000003')"));
  await assert.rejects(cambiar(apertura,'2026-10-31'),/cierre aprobado/);
  await db.close();
  console.log('OK: cambio de fecha de cargas de inventario — apertura, movimiento y lotes, registro, permisos, ventas previas, orden de la bodega y cierres.');
})().catch(e => { console.error(e); process.exit(1); });
