// Códigos únicos de clientes y proveedores (migracion_codigos_clientes_proveedores.sql):
// los existentes reciben código en orden, los nuevos uno libre, no se repiten
// dentro de una empresa y cada empresa lleva su numeración. Ejecutar con
// PGLITE_MODULE apuntando a @electric-sql/pglite si no está instalado aquí.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');

const migracion = fs.readFileSync(path.join(__dirname, '..', 'migracion_codigos_clientes_proveedores.sql'), 'utf8');

(async () => {
  const db = new PGlite();
  const filas = async (sql, p) => (await db.query(sql, p)).rows;
  try {
    await db.exec(`
      CREATE TABLE public.clinicas (id bigint PRIMARY KEY);
      CREATE TABLE public.clientes_comerciales (id bigserial PRIMARY KEY, clinica_id bigint NOT NULL REFERENCES public.clinicas(id), nombre text NOT NULL, activo boolean DEFAULT true);
      CREATE TABLE public.proveedores (id bigserial PRIMARY KEY, clinica_id bigint NOT NULL REFERENCES public.clinicas(id), nombre text NOT NULL, activo boolean DEFAULT true);
      INSERT INTO public.clinicas VALUES (9), (3);
      INSERT INTO public.clientes_comerciales (clinica_id, nombre) VALUES (9, 'Farmacia Gloria'), (3, 'Clínica Norte'), (9, 'Hospital San Rafael'), (9, 'Clínica Sur');
      INSERT INTO public.proveedores (clinica_id, nombre) VALUES (9, 'Distribuidora Central'), (9, 'Insumos del Pacífico'), (3, 'Droguería Uno');
    `);
    // Dos veces: la migración se puede repetir sin cambiar los códigos ya dados.
    let verificacion;
    for(let i = 0; i < 2; i++) {
      const r = await db.exec(migracion);
      verificacion = r[r.length - 1].rows;
    }
    assert.deepEqual(verificacion.map(x => [x.tabla, Number(x.sin_codigo), Number(x.repetidos)]), [['clientes', 0, 0], ['proveedores', 0, 0]]);
    assert.deepEqual(await filas('SELECT clinica_id, nombre, codigo FROM public.clientes_comerciales ORDER BY id'), [
      {clinica_id:9, nombre:'Farmacia Gloria', codigo:'CLI-0001'}, {clinica_id:3, nombre:'Clínica Norte', codigo:'CLI-0001'},
      {clinica_id:9, nombre:'Hospital San Rafael', codigo:'CLI-0002'}, {clinica_id:9, nombre:'Clínica Sur', codigo:'CLI-0003'}],
      'Los existentes se numeran en el orden en que se registraron, por empresa');
    assert.deepEqual((await filas('SELECT codigo FROM public.proveedores ORDER BY id')).map(x => x.codigo), ['PRV-0001', 'PRV-0002', 'PRV-0001']);

    // Uno nuevo sin código recibe el siguiente libre de su empresa.
    const [nuevo] = await filas("INSERT INTO public.clientes_comerciales (clinica_id, nombre) VALUES (9, 'Farmacia Nueva') RETURNING codigo");
    assert.equal(nuevo.codigo, 'CLI-0004');
    const [otraEmpresa] = await filas("INSERT INTO public.clientes_comerciales (clinica_id, nombre) VALUES (3, 'Otro') RETURNING codigo");
    assert.equal(otraEmpresa.codigo, 'CLI-0002', 'Cada empresa tiene su propia numeración');
    const [prov] = await filas("INSERT INTO public.proveedores (clinica_id, nombre, codigo) VALUES (9, 'Proveedor X', '') RETURNING codigo");
    assert.equal(prov.codigo, 'PRV-0003', 'Un código vacío también se genera');

    // Un código propio se guarda en mayúsculas; uno repetido se rechaza (sin importar mayúsculas).
    const [propio] = await filas("INSERT INTO public.clientes_comerciales (clinica_id, nombre, codigo) VALUES (9, 'Cliente VIP', ' vip-01 ') RETURNING codigo");
    assert.equal(propio.codigo, 'VIP-01');
    await assert.rejects(db.query("INSERT INTO public.clientes_comerciales (clinica_id, nombre, codigo) VALUES (9, 'Copia', 'cli-0001')"), /duplicate key|unique/);
    await assert.rejects(db.query("UPDATE public.clientes_comerciales SET codigo = 'CLI-0002' WHERE nombre = 'Farmacia Gloria'"), /duplicate key|unique/);
    // El mismo código en otra empresa sí se permite.
    await db.query("INSERT INTO public.clientes_comerciales (clinica_id, nombre, codigo) VALUES (3, 'Cliente VIP 3', 'VIP-01')");

    // Dejar el código vacío al editar conserva el que tenía.
    await db.query("UPDATE public.clientes_comerciales SET codigo = '', nombre = 'Farmacia Gloria S.A.' WHERE nombre = 'Farmacia Gloria'");
    assert.equal((await filas("SELECT codigo FROM public.clientes_comerciales WHERE nombre = 'Farmacia Gloria S.A.'"))[0].codigo, 'CLI-0001');
    // Tras un código a mano mayor, el siguiente automático continúa después de él.
    await db.query("UPDATE public.clientes_comerciales SET codigo = 'CLI-0050' WHERE nombre = 'Clínica Sur'");
    assert.equal((await filas("INSERT INTO public.clientes_comerciales (clinica_id, nombre) VALUES (9, 'Después') RETURNING codigo"))[0].codigo, 'CLI-0051');
    // Más de 9999 no se recorta.
    assert.equal((await filas("SELECT public._codigo_numerado('CLI', 12345) AS c"))[0].c, 'CLI-12345');
    console.log('codigos-clientes-sql: ok');
  } finally {
    await db.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
