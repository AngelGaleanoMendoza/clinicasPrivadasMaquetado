const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {PGlite} = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const leer = nombre => fs.readFileSync(path.join(__dirname, '..', nombre), 'utf8');

(async () => {
  const db = new PGlite();
  const medico = '00000000-0000-4000-8000-000000000011', caja = '00000000-0000-4000-8000-000000000012';
  const sesion = uid => db.query("SELECT set_config('app.usuario',$1,false)", [uid]);
  const escalar = async sql => Object.values((await db.query(sql)).rows[0])[0];
  const peticiones = 'public.laboratorio_solicitudes', muestras = 'public.laboratorio_muestras';
  const peticion = (clinica,paciente,cita,fecha) => db.query(
    `INSERT INTO ${peticiones} (clinica_id,paciente_id,cita_id,fecha_solicitud,tipo_examen) VALUES ($1,$2,$3,$4,'Hemograma') RETURNING id`,
    [clinica,paciente,cita,fecha]);
  const toma = (clinica,orden,fecha) => db.query(
    `INSERT INTO ${muestras} (clinica_id,solicitud_id,fecha_muestra,tipo_muestra) VALUES ($1,$2,$3,'Sangre')`, [clinica,orden,fecha]);
  const linea = (factura,orden,tipo='laboratorio',cantidad=1) => db.query(
    'INSERT INTO factura_items (factura_id,laboratorio_solicitud_id,tipo,cantidad) VALUES ($1,$2,$3,$4)',[factura,orden,tipo,cantidad]);
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.usuario', true),'')::uuid $$;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{}'::jsonb $$;
      GRANT USAGE ON SCHEMA auth TO authenticated;
      CREATE TABLE clinicas (id bigint PRIMARY KEY,tipo text);
      CREATE TABLE profiles (id uuid PRIMARY KEY,clinica_id bigint,rol text,email text,permisos jsonb);
      CREATE FUNCTION get_my_clinica_id() RETURNS bigint LANGUAGE sql STABLE AS $$ SELECT clinica_id FROM public.profiles WHERE id=auth.uid() $$;
      CREATE FUNCTION is_superadmin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS(SELECT FROM public.profiles WHERE id=auth.uid() AND rol='superadmin') $$;
      CREATE TABLE pacientes (id bigint PRIMARY KEY,clinica_id bigint NOT NULL);
      CREATE TABLE citas (id bigint PRIMARY KEY,clinica_id bigint NOT NULL,paciente_id bigint,fecha date,estado text);
      CREATE TABLE inventario (id bigint PRIMARY KEY,clinica_id bigint NOT NULL,stock_actual numeric NOT NULL DEFAULT 0);
      CREATE TABLE inventario_movimientos (id bigserial PRIMARY KEY,clinica_id bigint,inventario_id bigint,tipo text,cantidad numeric,motivo text,fecha date);
      CREATE TABLE finanzas (id bigserial PRIMARY KEY,clinica_id bigint,tipo text,categoria text,descripcion text,monto numeric,fecha date,
        metodo_pago text,referencia text,creado_por text);
      CREATE TABLE facturas (id bigserial PRIMARY KEY,clinica_id bigint NOT NULL,paciente_id bigint,cita_id bigint,estado text,
        fecha date,numero text,paciente_nombre text,subtotal numeric,impuesto_pct numeric,impuesto numeric,total numeric,notas text);
      CREATE TABLE factura_items (id bigserial PRIMARY KEY,factura_id bigint REFERENCES facturas(id),
        tipo text CHECK(tipo IN ('consulta','procedimiento','producto','servicio')),cantidad numeric,
        descripcion text,precio_unitario numeric,subtotal numeric,inventario_id bigint);
      INSERT INTO clinicas VALUES (1,'clinica'), (2,'clinica'), (3,'empresa_medica');
      INSERT INTO profiles VALUES ('${medico}',1,'medico',null,null), ('${caja}',1,'recepcion',null,'["finanzas"]');
      INSERT INTO pacientes VALUES (1,1), (2,2), (3,1);
      INSERT INTO citas VALUES (1,1,1,'2026-11-01','completada'), (2,2,2,'2026-11-01','completada'),
        (3,1,1,'2026-11-05','completada'),(4,1,1,'2026-11-01','no_asistio');
      INSERT INTO facturas (clinica_id,paciente_id,cita_id,estado) VALUES
        (1,1,1,'pendiente'), (1,1,1,'pendiente'), (1,1,3,'pendiente'), (2,2,2,'pendiente');
      INSERT INTO inventario VALUES (9,2,8),(10,1,1);
      GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
      GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;
    `);
    await db.exec(leer('migracion_laboratorio.sql'));
    await db.exec(leer('migracion_laboratorio.sql'));
    const auditoria = await db.query(leer('audit_migraciones.sql'));
    assert.equal(auditoria.rows.find(fila=>fila.Archivo==='migracion_laboratorio.sql')?.Estado,'APLICADA');
    const [bloqueRls]=leer('rls_setup.sql').match(/DO \$rls_laboratorio\$[\s\S]*?END \$rls_laboratorio\$;/);
    await db.exec(bloqueRls);
    await db.exec('SET ROLE authenticated');
    await sesion(medico);
    const {rows:[{id}]} = await peticion(1,1,1,'2026-11-01');
    const {rows:[{id:otro}]} = await peticion(1,1,3,'2026-11-05');
    await assert.rejects(peticion(1,3,1,'2026-11-01'));
    await assert.rejects(peticion(2,2,2,'2026-11-01'));
    await assert.rejects(peticion(1,1,1,'2026-10-30'));
    await assert.rejects(peticion(1,1,4,'2026-11-01'));
    await toma(1,id,'2026-11-02'); await toma(1,id,'2026-11-03');
    await assert.rejects(toma(1,id,'2026-10-31'));
    await assert.rejects(toma(2,id,'2026-11-02'));
    await assert.rejects(db.query("UPDATE citas SET fecha='2026-12-01' WHERE id=1"));
    await assert.rejects(db.query("UPDATE citas SET estado='cancelada' WHERE id=1"));
    await assert.rejects(linea(1,id));
    await db.exec(`UPDATE profiles SET permisos='[]' WHERE id='${medico}'`);
    assert.equal(await escalar(`SELECT count(*) FROM ${peticiones}`),0);
    await db.exec(`UPDATE profiles SET permisos='["exportar"]' WHERE id='${medico}'`);
    assert.equal(await escalar(`SELECT count(*) FROM ${muestras}`),2);
    await assert.rejects(toma(1,id,'2026-11-04'));
    await sesion(caja);
    assert.equal(await escalar(`SELECT count(*) FROM ${peticiones}`),2);
    assert.equal(await escalar(`SELECT count(*) FROM ${muestras}`),0);
    await assert.rejects(linea(1,null)); await assert.rejects(linea(1,id,'servicio')); await assert.rejects(linea(1,id,'laboratorio',2));
    await assert.rejects(linea(3,id)); await assert.rejects(linea(4,id));
    await linea(1,id); await assert.rejects(linea(2,id),/lab_una_factura_vigente/);
    await assert.rejects(db.query("UPDATE factura_items SET tipo='servicio',laboratorio_solicitud_id=NULL WHERE factura_id=1"));
    await assert.rejects(db.query('UPDATE facturas SET paciente_id=3 WHERE id=1'));
    await db.query("UPDATE facturas SET estado='pagada' WHERE id=1");
    await db.query("UPDATE facturas SET estado='anulada' WHERE id=1");
    await linea(2,id);
    await assert.rejects(db.query("UPDATE facturas SET estado='pendiente' WHERE id=1"));
    assert.equal(await escalar(`SELECT count(*) FROM factura_items WHERE laboratorio_solicitud_id=${id}`),2);
    const cabecera = {clinica_id:1,paciente_id:1,cita_id:3,fecha:'2026-11-05',numero:'F-005',paciente_nombre:'Paciente'};
    const examen = {tipo:'laboratorio',cantidad:1,precio_unitario:100,laboratorio_solicitud_id:otro,descripcion:'Texto recibido'};
    const consulta = {tipo:'consulta',cantidad:1,precio_unitario:50,descripcion:'Consulta'};
    const facturar = (cab,lineas) => db.query('SELECT facturar_examenes_laboratorio($1,$2) AS id',
      [JSON.stringify(cab), JSON.stringify(lineas)]);
    await assert.rejects(facturar(cabecera,[examen,examen]),/lab_una_factura_vigente/);
    await assert.rejects(facturar(cabecera,[examen,{...consulta,tipo:'producto',inventario_id:9}]));
    await assert.rejects(facturar({...cabecera,cita_id:1},[examen]));
    assert.equal(await escalar('SELECT count(*) FROM facturas'),4);
    const producto = {tipo:'producto',cantidad:2,precio_unitario:25,descripcion:'Producto',inventario_id:10};
    const {rows:[{id:mixta}]} = await facturar(cabecera,[examen,consulta,producto]);
    assert.equal(Number(await escalar(`SELECT total FROM facturas WHERE id=${mixta}`)),200);
    assert.equal(await escalar(`SELECT descripcion FROM factura_items WHERE factura_id=${mixta} AND tipo='laboratorio'`),'Hemograma');
    await assert.rejects(facturar(cabecera,[examen]),/lab_una_factura_vigente/);
    const pagar = () => escalar(`SELECT cobrar_examenes_laboratorio(${mixta},'efectivo','2026-11-07','Caja')`);
    await assert.rejects(pagar(),/Existencia insuficiente/);
    assert.equal(await escalar(`SELECT estado FROM facturas WHERE id=${mixta}`),'pendiente');
    assert.equal(await escalar(`SELECT count(*) FROM finanzas WHERE factura_id=${mixta}`),0);
    await db.exec('UPDATE inventario SET stock_actual=5 WHERE id=10');
    // Un fallo al insertar el ingreso revierte el movimiento y la salida de stock.
    await db.exec('RESET ROLE; ALTER TABLE finanzas ADD CONSTRAINT rechazo_prueba CHECK (monto<200); SET ROLE authenticated');
    await assert.rejects(pagar(),/rechazo_prueba/);
    assert.equal(await escalar(`SELECT count(*) FROM inventario_movimientos WHERE factura_id=${mixta}`),0);
    assert.equal(Number(await escalar('SELECT stock_actual FROM inventario WHERE id=10')),5);
    await db.exec('RESET ROLE; ALTER TABLE finanzas DROP CONSTRAINT rechazo_prueba; SET ROLE authenticated');
    assert.equal(await pagar(),true); assert.equal(await pagar(),false);
    assert.equal(Number(await escalar('SELECT stock_actual FROM inventario WHERE id=10')),3);
    assert.equal(await escalar(`SELECT count(*) FROM inventario_movimientos WHERE factura_id=${mixta}`),1);
    assert.equal(Number(await escalar(`SELECT sum(monto) FROM finanzas WHERE factura_id=${mixta}`)),200);
    await db.query("UPDATE facturas SET estado='anulada' WHERE id=$1",[mixta]);
    await facturar({...cabecera,numero:'F-006'},[examen]);
    // El borrado autorizado del paciente conserva las líneas y permite borrar sus registros clínicos.
    await db.query('UPDATE facturas SET paciente_id=NULL,cita_id=NULL WHERE paciente_id=1');
    await db.query('DELETE FROM citas WHERE paciente_id=1');
    assert.equal(await escalar(`SELECT count(*) FROM ${peticiones}`),0);
    assert.equal(await escalar("SELECT count(*) FROM factura_items WHERE tipo='laboratorio' AND laboratorio_solicitud_id IS NULL"),4);
    await db.exec(`UPDATE profiles SET rol='superadmin' WHERE id='${caja}'`);
    await linea(1,null); // Restaura una línea histórica tras eliminar al paciente.
    assert.equal(await escalar("SELECT permite_laboratorio(3,ARRAY['finanzas'])"),false);
    // Recupera primero los IDs altos del respaldo y luego un lote más antiguo.
    await db.exec(`
      INSERT INTO citas (id,clinica_id,paciente_id,fecha,estado) VALUES (5,1,1,'2026-11-08','completada');
      INSERT INTO ${peticiones} (id,clinica_id,paciente_id,cita_id,fecha_solicitud,tipo_examen)
        VALUES (700,1,1,5,'2026-11-08','Petición recuperada'),(702,1,1,5,'2026-11-08','Otra petición');
      INSERT INTO ${peticiones} (id,clinica_id,paciente_id,cita_id,fecha_solicitud,tipo_examen)
        VALUES (100,1,1,5,'2026-11-08','Petición anterior');
      INSERT INTO ${muestras} (id,clinica_id,solicitud_id,fecha_muestra,tipo_muestra)
        VALUES (900,1,702,'2026-11-08','Muestra recuperada');
    `);
    assert.equal((await peticion(1,1,5,'2026-11-08')).rows[0].id,703);
    await toma(1,703,'2026-11-09');
    assert.equal(await escalar(`SELECT id FROM ${muestras} WHERE solicitud_id=703`),901);
    console.log('OK: peticiones por visita, muestras históricas, RLS, cobro único, anulación y eliminación de paciente.');
  } finally { await db.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
