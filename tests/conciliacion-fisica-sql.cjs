// PostgreSQL aislado, sin conexión a Supabase. Usar NODE_PATH o PGLITE_MODULE.
const test = require('node:test');
const assert = require('node:assert/strict');
const {leer,preparar}=require('./fixtures/conteo.cjs');
const modulo = process.env.PGLITE_MODULE || '@electric-sql/pglite';
let disponible = true;
try { require.resolve(modulo); } catch (e) {
  if (e.code !== 'MODULE_NOT_FOUND') throw e;
  disponible = false;
}

test('Conciliación física en PostgreSQL', { skip: disponible ? false : 'Integración omitida, falta @electric-sql/pglite' }, async () => {
  const {PGlite} = require(modulo);
  const db = new PGlite();
  try {
    await preparar(db);
    const migracion = leer('migracion_conciliacion_fisica.sql');
    await db.exec(migracion);
    await db.exec(migracion);
    await db.exec('SET ROLE authenticated');
    const valor = async (sql, args=[]) => (await db.query(sql,args)).rows[0].r;
    const conciliar = (filas,revision=null,seleccion=[],empresa=10,fecha='2025-11-30') =>
      valor('SELECT public.conciliar_inventario_fisico($1,$2,$3,$4,$5,$6) AS r',
        [empresa,fecha,JSON.stringify(filas),revision!==null,revision,JSON.stringify(seleccion)]);
    const fila = (fila,nombre,existencia,conteo,otros={}) =>
      ({fila,nombre,unidad:'unidad',existencia,conteo,nota:'',pendiente:false,par:null,...otros});
    const elegir = (fila,motivo='conteo') => ({fila,motivo});
    const saldo = id => valor('SELECT stock_actual::float8 r FROM inventario WHERE id=$1',[id]);
    const lotes = id => valor('SELECT sum(cantidad_disponible)::float8 r FROM inventario_lotes WHERE inventario_id=$1',[id]);
    const movimientos = id => valor('SELECT count(*)::int r FROM inventario_movimientos WHERE inventario_id=$1',[id]);
    const rechazo = promesa => assert.rejects(promesa, e=>e.code==='P0001' || e.code==='42501');
    const gasas = fila(4,'Gasas',5,3);
    const sondas = fila(5,'Sondas',5,3);
    const muestra = fila(6,'Muestra',2,null,{pendiente:true,nota:'QUITAR'});
    const ambiguo = fila(7,'Ambiguo',1,0);
    const todos = [gasas,sondas,muestra,ambiguo];

    // No inventar un ajuste por una factura cuya salida nunca se guardó.
    await db.exec("BEGIN; RESET ROLE; DELETE FROM inventario_movimientos WHERE inventario_id=1 AND tipo='salida'; SET ROLE authenticated");
    const incompleta=await conciliar([gasas]);
    assert.equal(incompleta.filas[0].estado,'bloqueado');
    assert.match(incompleta.filas[0].aviso,/facturas/);
    await db.exec('ROLLBACK');

    // Un cierre aprobado y una apertura del mismo corte son dos referencias al mismo saldo.
    await db.exec(`BEGIN; RESET ROLE;
      UPDATE controles_inventario SET fecha='2025-10-31';
      UPDATE inventario_movimientos SET fecha='2025-10-31' WHERE motivo LIKE 'Excel · Apertura%';
      INSERT INTO cierres_maestro(clinica_id,mes,fuentes,aprobado_por)
        SELECT 10,'2025-10-01',jsonb_build_object('conteos',filas),auth.uid() FROM controles_inventario;
      SET ROLE authenticated`);
    assert.equal((await conciliar([gasas])).filas[0].estado,'reparar');
    await db.exec('ROLLBACK');

    // La vista previa se valida también en el servidor y no escribe ni consume lotes.
    const previa = await conciliar(todos);
    const estado = n => previa.filas.find(f=>f.fila===n);
    assert.ok(previa.revision);
    assert.equal(estado(4).estado,'reparar');
    assert.equal(Number(estado(4).kardex),3);
    assert.equal(Number(estado(4).delta),0);
    assert.equal(estado(5).estado,'ajuste');
    assert.equal(Number(estado(5).delta),-2);
    assert.equal(estado(6).estado,'pendiente');
    assert.equal(estado(7).estado,'bloqueado');
    await rechazo(conciliar(todos,previa.revision,[elegir(4),elegir(5),elegir(7)]));
    await rechazo(conciliar(todos,previa.revision,[elegir(6)]));
    await rechazo(conciliar(todos,previa.revision,[elegir(5),elegir(5)]));
    await rechazo(conciliar([gasas,{...gasas,fila:20}]));
    assert.equal(await saldo(1),5);
    assert.equal(await saldo(5),2);
    assert.equal(await lotes(2),5);

    // Reintento de una misma solicitud sin duplicar las salidas ni afectar otra empresa.
    const guardar = () => conciliar(todos,previa.revision,[elegir(4),elegir(5)]);
    const registro = await guardar();
    assert.ok(registro.id);
    assert.equal((await guardar()).id,registro.id);
    await rechazo(conciliar(todos,previa.revision,[elegir(5)]));
    assert.equal(await valor('SELECT count(*)::int r FROM conciliaciones_fisicas'),1);
    assert.deepEqual(await Promise.all([saldo(1),lotes(1),movimientos(1)]),[3,3,2]);
    assert.deepEqual(await Promise.all([saldo(2),lotes(2),movimientos(2)]),[3,3,3]);
    assert.equal(await saldo(8),55);
    assert.equal(await saldo(5),2);
    assert.deepEqual(await valor(`SELECT jsonb_build_array(tipo,cantidad,valor_costo) r FROM inventario_movimientos
      WHERE inventario_id=2 AND motivo LIKE 'Ajuste%'`),['salida',2,16]);
    assert.equal((await conciliar([gasas])).filas[0].estado,'bloqueado');
    assert.equal((await conciliar([gasas],null,[],10,'2025-12-01')).filas[0].estado,'igual');

    // Cuatro cajas cambian de producto, sin venta ni compra y con el mismo valor en ambas patas.
    const traslado = [
      fila(8,'Guantes A',4,0,{unidad:'caja',par:9,nota:'PASAR A GUANTES B'}),
      fila(9,'Guantes B',38,42,{unidad:'caja',par:8,nota:'RECIBIR DE GUANTES A'})
    ];
    await db.exec('RESET ROLE; UPDATE inventario_lotes SET costo_unitario=100 WHERE inventario_id=4; UPDATE inventario SET costo_unitario=100 WHERE id=4; SET ROLE authenticated');
    const par = await conciliar(traslado);
    assert.deepEqual(par.filas.map(x=>x.estado),['traslado','traslado']);
    const desigual = await conciliar([traslado[0],{...traslado[1],conteo:41}]);
    assert.deepEqual(desigual.filas.map(x=>x.estado),['bloqueado','bloqueado']);
    await rechazo(conciliar(traslado,par.revision,[elegir(8,'traslado')]));
    assert.deepEqual(await Promise.all([saldo(3),saldo(4)]),[4,38]);
    await conciliar(traslado,par.revision,[elegir(8,'traslado'),elegir(9,'traslado')]);
    assert.deepEqual(await Promise.all([saldo(3),saldo(4)]),[0,42]);
    assert.deepEqual(await Promise.all([lotes(3),lotes(4)]),[0,42]);
    assert.equal(await valor('SELECT costo_unitario::float8 r FROM inventario WHERE id=4'),106.9048);
    assert.deepEqual(await valor(`SELECT jsonb_agg(jsonb_build_array(cantidad_disponible,costo_unitario) ORDER BY costo_unitario) r
      FROM inventario_lotes WHERE inventario_id=4 AND fecha_ingreso='2025-11-30'`),[[2,172],[2,173]]);
    assert.deepEqual(await valor(`SELECT jsonb_agg(jsonb_build_array(tipo,cantidad,valor_costo) ORDER BY inventario_id) r
      FROM inventario_movimientos WHERE motivo LIKE 'Traslado%'`),[['salida',4,690],['entrada',4,690]]);
    assert.deepEqual(await valor(`SELECT jsonb_build_array((SELECT count(*) FROM compras),(SELECT count(*) FROM ventas),
      (SELECT sum(cantidad) FROM venta_items)) r`),[0,1,4]);

    // No interpretar una celda vacía como cero. Solo dar de baja con motivo explícito.
    const baja = await conciliar([muestra]);
    await conciliar([muestra],baja.revision,[elegir(6,'muestra')]);
    assert.equal(await saldo(5),0);
    assert.equal(await movimientos(5),2);
    assert.equal(await valor("SELECT motivo LIKE 'Ajuste por muestra%' r FROM inventario_movimientos WHERE inventario_id=5 AND tipo='salida'"),true);
    assert.equal(await valor("SELECT valor_costo r FROM inventario_movimientos WHERE inventario_id=5 AND tipo='salida'"),null);

    // Conservar las entradas posteriores y bloquear un faltante intermedio.
    const frascos = fila(10,'Frascos',3,2);
    const sueros = fila(11,'Sueros',3,2);
    const corte = await conciliar([frascos,sueros]);
    assert.equal(corte.filas.find(x=>x.fila===11).estado,'bloqueado');
    await conciliar([frascos,sueros],corte.revision,[elegir(10)]);
    assert.equal(await saldo(9),3);
    assert.equal(await saldo(11),3);

    // Un cambio concurrente en el lote invalida la confirmación previa, aunque el stock no varíe.
    const aumentar = [fila(12,'Algodón',1,2)];
    const inicial = await conciliar(aumentar);
    await db.exec("RESET ROLE; UPDATE inventario_lotes SET lote='Actualizado' WHERE inventario_id=10; SET ROLE authenticated");
    await rechazo(conciliar(aumentar,inicial.revision,[elegir(12)]));
    assert.equal(await saldo(10),1);
    const vigente = await conciliar(aumentar);
    await conciliar(aumentar,vigente.revision,[elegir(12)]);
    assert.equal(await saldo(10),2);
    assert.equal(await movimientos(10),2);

    await rechazo(conciliar([gasas],null,[],20));
    const futuro = await conciliar([gasas],null,[],10,'2999-12-31');
    assert.match(futuro.aviso,/fecha futura/);
    await assert.rejects(conciliar([gasas],futuro.revision,[elegir(4)],10,'2999-12-31'),/fecha futura/);
    await db.exec("SET test.uid='c0000000-0000-0000-0000-000000000002'");
    await rechazo(conciliar([gasas]));
    await db.exec(`RESET ROLE; SET test.uid='c0000000-0000-0000-0000-000000000001';
      INSERT INTO cierres_maestro(clinica_id,mes,fuentes,aprobado_por) VALUES(10,'2025-11-01','{}',auth.uid());
      SET ROLE authenticated`);
    const cerrado = await conciliar([gasas]);
    assert.match(cerrado.aviso,/cierre aprobado/);
    await assert.rejects(conciliar([gasas],cerrado.revision,[elegir(4)]),/cierre aprobado/);
    await db.exec('SET ROLE anon');
    await assert.rejects(conciliar([gasas]),e=>e.code==='42501');
  } finally {
    await db.close();
  }
});
