const test = require('node:test');
const assert = require('node:assert/strict');
const {leer, preparar} = require('./fixtures/conteo.cjs');
const modulo = process.env.PGLITE_MODULE || '@electric-sql/pglite';
let disponible = true;
try { require.resolve(modulo); } catch (e) {
  if (e.code !== 'MODULE_NOT_FOUND') throw e;
  disponible = false;
}

test('Conteo integral, costos de saldos y rectificación sin duplicar movimientos', {
  skip: disponible ? false : 'Integración omitida, falta @electric-sql/pglite'
}, async () => {
  const {PGlite} = require(modulo);
  const db = new PGlite();
  try {
    await preparar(db);
    const huella = async () => (await db.query('SELECT public._huella_control_inventario(10,1) AS r')).rows[0].r;
    const anterior = await huella();
    const migracion = leer('migracion_conciliacion_fisica.sql');
    await db.exec(migracion);
    await db.exec(migracion);
    assert.equal(await huella(),anterior);
    await db.exec('BEGIN; UPDATE inventario_lotes SET costo_conciliado=11 WHERE inventario_id=1');
    assert.notEqual(await huella(),anterior);
    await db.exec('ROLLBACK');
    await db.exec(`
      INSERT INTO clinicas VALUES (30,'empresa_medica');
      INSERT INTO profiles(id,clinica_id,rol) VALUES
        ('c0000000-0000-0000-0000-000000000003',30,'admin_empresa'),
        ('c0000000-0000-0000-0000-000000000004',30,'farmaceutico');
      INSERT INTO inventario(id,clinica_id,nombre,unidad,stock_actual,costo_unitario) VALUES
        (30,30,'Sonda','unidad',6,7.82),(31,30,'Hilo','unidad',16,21),
        (32,30,'Jeringa','caja',1,431.25),(33,30,'Sin conteo','unidad',0,NULL),
        (34,30,'Otro','unidad',2,9),(35,20,'Hilo','unidad',16,44);
      INSERT INTO inventario_movimientos(clinica_id,inventario_id,fecha,tipo,cantidad,motivo)
        SELECT clinica_id,id,'2025-11-01','entrada',stock_actual,'Existencia inicial'
        FROM inventario WHERE id>=30 AND stock_actual>0;
      INSERT INTO inventario_lotes(clinica_id,inventario_id,lote,fecha_ingreso,cantidad_inicial,cantidad_disponible,costo_unitario) VALUES
        (30,30,'A','2025-11-01',6,6,7.82),(30,30,'Agotado','2025-11-01',1,0,8),
        (30,31,'B','2025-11-01',16,16,21),(30,34,'C','2025-11-01',2,2,10),
        (20,35,'Otra empresa','2025-11-01',16,16,44);
      SET test.uid='c0000000-0000-0000-0000-000000000003';
      SET ROLE authenticated;
    `);
    const valor = async (sql,args=[]) => (await db.query(sql,args)).rows[0].r;
    const conciliar = (filas,revision=null,seleccion=[],empresa=30,fecha='2025-11-30') =>
      valor('SELECT public.conciliar_inventario_fisico($1,$2,$3,$4,$5,$6) AS r',
        [empresa,fecha,JSON.stringify(filas),revision!==null,revision,JSON.stringify(seleccion)]);
    const fila = (fila,nombre,existencia,conteo,costo_excel,otros={}) => ({
      fila,nombre,unidad:'unidad',existencia,conteo,nota:'',pendiente:false,par:null,
      marcada:true,solo_referencia:false,costo_excel,valor_excel:Number((conteo*costo_excel).toFixed(7)),...otros
    });
    const elegir = (fila,otros={}) => ({fila,motivo:'conteo',...otros});
    const rechazo = promesa => assert.rejects(promesa, e=>['P0001','42501'].includes(e.code));
    const resumen = id => valor(`SELECT jsonb_build_array(stock_actual,costo_unitario,
      (SELECT count(*) FROM inventario_movimientos WHERE inventario_id=$1)) r FROM inventario WHERE id=$1`,[id]);
    const lote = nombre => valor(`SELECT jsonb_build_array(cantidad_disponible,costo_unitario,costo_conciliado) r
      FROM inventario_lotes WHERE lote=$1`,[nombre]);
    const sonda = fila(189,'Sonda',6,6,9.0143,{marcada:false});
    const hilo = fila(97,'Hilo',16,14,18.9824);
    const cero = fila(120,'Jeringa',1,0,431.25,{unidad:'caja'});
    const referencia = fila(121,'Sin conteo',0,null,null,{solo_referencia:true,marcada:false});
    const filas = [hilo,cero,referencia,sonda];
    const seleccion = [elegir(97,{acepta_costo:true}),elegir(120),elegir(189,{acepta_costo:true})];

    await rechazo(conciliar(filas,null,[],10));
    await db.exec("SET test.uid='c0000000-0000-0000-0000-000000000004'");
    await rechazo(conciliar(filas));
    await db.exec("SET test.uid='c0000000-0000-0000-0000-000000000003'");
    for (const campos of [{costo_excel:-1,valor_excel:-6},{costo_excel:0.12345,valor_excel:0.7407},
      {valor_excel:54.01},{conteo:-1},{conteo:0.0001},{solo_referencia:true},{costo_excel:null,valor_excel:0}]) {
      await rechazo(conciliar([{...sonda,...campos}]));
    }
    await rechazo(conciliar([sonda,{...hilo,costo_excel:undefined}]));
    const previa = await conciliar(filas);
    const ver = n => previa.filas.find(f=>f.fila===n);
    assert.equal(previa.valoracion,true);
    assert.equal(previa.valor_excel,319.84);
    assert.equal(previa.valor_sistema,834.17);
    assert.deepEqual(previa.fuera_excel.map(f=>f.nombre),['Otro']);
    assert.equal(ver(189).estado,'costo');
    assert.equal(ver(189).costo_anterior,7.82);
    assert.equal(ver(189).valor_anterior,46.92);
    assert.equal(ver(189).ajustar_costo,true);
    assert.equal(ver(189).marcada,false);
    assert.equal(ver(97).delta,-2);
    assert.equal(ver(97).ajustar_costo,true);
    assert.equal(ver(120).delta,-1);
    assert.equal(ver(121).estado,'referencia');
    const sinConteo = [{...referencia,nombre:'Hilo',costo_excel:21}];
    const pendiente = await conciliar(sinConteo);
    assert.equal(pendiente.filas[0].estado,'bloqueado');
    await rechazo(conciliar(sinConteo,pendiente.revision,[elegir(121)]));
    const fraccion = fila(122,'Otro',2,2,0.0025);
    assert.equal((await conciliar([...filas,fraccion])).valor_excel,319.84);
    const loteDistinto = (await conciliar([fila(122,'Otro',2,2,9)])).filas[0];
    assert.equal(loteDistinto.costo_anterior,9);
    assert.equal(loteDistinto.valor_anterior,20);
    assert.equal(loteDistinto.ajustar_costo,true);
    await rechazo(conciliar(filas,previa.revision,[...seleccion,elegir(121)]));
    await rechazo(conciliar(filas,previa.revision,[seleccion[0],elegir(189)]));
    await rechazo(conciliar(filas,previa.revision,[elegir(97)]));
    assert.deepEqual(await resumen(31),[16,21,1]);
    assert.deepEqual(await lote('A'),[6,7.82,null]);
    await db.exec("RESET ROLE; UPDATE inventario_lotes SET lote='A2' WHERE lote='A'; SET ROLE authenticated");
    await rechazo(conciliar(filas,previa.revision,seleccion));
    const valida = await conciliar(filas);
    const guardar = () => conciliar(filas,valida.revision,seleccion);
    const comprobante = await guardar();
    assert.equal((await guardar()).id,comprobante.id);
    assert.equal(comprobante.filas.length,3);
    assert.equal(comprobante.filas.find(f=>f.fila===189).costo_anterior,7.82);
    assert.equal(comprobante.filas.find(f=>f.fila===189).valor_guardado,54.0858);
    assert.equal(comprobante.filas.find(f=>f.fila===97).valor_guardado,265.7536);
    assert.deepEqual(await resumen(30),[6,9.0143,1]);
    assert.deepEqual(await resumen(31),[14,18.9824,2]);
    assert.deepEqual(await resumen(32),[0,431.25,2]);
    assert.deepEqual(await resumen(33),[0,null,0]);
    assert.deepEqual(await lote('A2'),[6,7.82,9.0143]);
    assert.deepEqual(await lote('Agotado'),[0,8,null]);
    assert.deepEqual(await lote('B'),[14,21,18.9824]);
    assert.deepEqual(await lote('Otra empresa'),[16,44,null]);
    const repetida = await conciliar(filas);
    assert.equal(repetida.valor_sistema,339.84);
    await rechazo(conciliar(filas,repetida.revision,seleccion));
    const corregida = [fila(97,'Hilo',16,13,18.9824)];
    const revisar = await conciliar(corregida);
    assert.equal(revisar.filas[0].rectifica,true);
    assert.equal(revisar.filas[0].delta,-1);
    await rechazo(conciliar(corregida,revisar.revision,[elegir(97)]));
    await conciliar(corregida,revisar.revision,[elegir(97,{acepta_rectificacion:true})]);
    assert.deepEqual(await resumen(31),[13,18.9824,3]);
    assert.deepEqual(await lote('B'),[13,21,18.9824]);
    assert.equal(await valor(`SELECT valor_costo::float8 r FROM inventario_movimientos
      WHERE inventario_id=31 ORDER BY id DESC LIMIT 1`),18.98);

    await db.exec(`RESET ROLE;
      INSERT INTO inventario(id,clinica_id,nombre,unidad,stock_actual,costo_unitario) VALUES
        (36,30,'Sin apertura','unidad',3,NULL);
      INSERT INTO cierres_maestro(clinica_id,mes,fuentes,aprobado_por)
        VALUES (30,'2025-11-01','{}',auth.uid());
      SET ROLE authenticated`);
    const sinApertura = await conciliar([fila(130,'Sin apertura',3,0,null)],null,[],30,'2025-12-31');
    assert.equal(sinApertura.valor_sistema,null);
    assert.equal(sinApertura.filas[0].estado,'bloqueado');
    assert.match(sinApertura.filas[0].aviso,/apertura/);
    const cerrada = await conciliar([fraccion]);
    assert.match(cerrada.aviso,/cierre/i);
    await rechazo(conciliar([fraccion],cerrada.revision,[elegir(122,{acepta_costo:true})]));
    await db.exec("SET test.uid='c0000000-0000-0000-0000-000000000001'");
    const posteriores = [fila(91,'Frascos',3,3,10),fila(92,'Sueros',3,3,11)];
    const posterior = await conciliar(posteriores,null,[],10);
    assert.equal(posterior.posteriores,true);
    assert.deepEqual(posterior.filas.map(f=>f.estado),['bloqueado','bloqueado']);
    await rechazo(conciliar(posteriores,posterior.revision,[elegir(92,{acepta_costo:true})],10));
    assert.deepEqual(await resumen(11),[3,8,3]);
    const par = [
      fila(71,'Guantes B',38,42,172.5,{unidad:'caja',par:83}),
      fila(83,'Guantes A',4,0,172.5,{unidad:'caja',par:71})
    ];
    const parElegido = par.map(f=>elegir(f.fila,{motivo:'traslado'}));
    const costoDistinto = [fila(71,'Guantes B',38,42,172.4999,{unidad:'caja',par:83}),par[1]];
    const incompatible = await conciliar(costoDistinto,null,[],10);
    assert.deepEqual(incompatible.filas.map(f=>f.estado),['bloqueado','bloqueado']);
    await rechazo(conciliar(costoDistinto,incompatible.revision,parElegido.map(e=>({...e,acepta_costo:true})),10));
    const traslado = await conciliar(par,null,[],10);
    assert.deepEqual(traslado.filas.map(f=>f.estado),['traslado','traslado']);
    await rechazo(conciliar(par,traslado.revision,parElegido.slice(0,1),10));
    const trasladadas = await conciliar(par,traslado.revision,parElegido,10);
    assert.equal(trasladadas.filas.find(f=>f.fila===71).valor_guardado,7245);
    assert.equal(trasladadas.filas.find(f=>f.fila===83).valor_guardado,0);
  } finally { await db.close(); }
});
