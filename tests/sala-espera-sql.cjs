// Sala de espera (migracion_sala_espera.sql): el enlace público devuelve solo a
// quienes ya llegaron hoy a esa clínica, y no abre nada más. Ejecutar con
// PGLITE_MODULE apuntando a @electric-sql/pglite si no está instalado aquí.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const migracion = fs.readFileSync(path.join(__dirname, '..', 'migracion_sala_espera.sql'), 'utf8');
const T9 = 'a'.repeat(48), T3 = 'b'.repeat(48);

(async () => {
  const db = new PGlite();
  const uno = async (sql, p) => (await db.query(sql, p)).rows[0];
  const sala = async (token, dias = 0) => (await uno('SELECT public.sala_espera_publica($1, current_date + $2::int) AS r', [token, dias])).r;
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE TABLE public.clinicas (id bigint PRIMARY KEY, nombre text, logo_url text);
      CREATE TABLE public.profiles (id uuid PRIMARY KEY, nombre text, clinica_id bigint);
      CREATE TABLE public.pacientes (id bigint PRIMARY KEY, clinica_id bigint, nombre text, apellidos text, identificacion text);
      CREATE TABLE public.citas (id bigserial PRIMARY KEY, clinica_id bigint, paciente_id bigint, medico_id uuid, fecha date, hora time, motivo text, estado text DEFAULT 'pendiente');
      ALTER TABLE public.citas ENABLE ROW LEVEL SECURITY; ALTER TABLE public.clinicas ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA public TO anon; GRANT SELECT ON public.citas, public.clinicas TO anon;
      INSERT INTO public.clinicas VALUES (9, 'Clínica Centro', 'logo.png'), (3, 'Clínica Norte', NULL);
      INSERT INTO public.profiles VALUES ('00000000-0000-0000-0000-000000000001', 'Dra. Rivas', 9);
      INSERT INTO public.pacientes VALUES (1, 9, 'Ana María', 'De la Cruz', '001-SECRETA'), (2, 9, 'Luis', 'Mora', 'x'), (3, 3, 'Otra', 'Clínica', 'x');
      INSERT INTO public.citas (clinica_id, paciente_id, medico_id, fecha, hora, motivo) VALUES
        (9, 1, '00000000-0000-0000-0000-000000000001', current_date, '09:30', 'MOTIVO PRIVADO'),
        (9, 2, NULL, current_date, '10:00', 'x'), (3, 3, NULL, current_date, '08:00', 'x');
    `);
    let r;
    for(let i = 0; i < 2; i++) r = await db.exec(migracion);   // repetible
    assert.deepEqual(Object.values(r[r.length - 1].rows[0]).map(Number), [4, 1, 1]);
    await db.exec(`UPDATE public.profiles SET especialidad = 'Pediatría';
      UPDATE public.clinicas SET sala_espera_token = CASE id WHEN 9 THEN '${T9}' ELSE '${T3}' END;`);

    assert.equal(await sala(T9), null, 'Con la opción apagada el enlace no devuelve nada');
    await db.exec('UPDATE public.clinicas SET sala_espera = true WHERE id = 9');
    assert.equal(await sala('c'.repeat(48)), null, 'Clave inventada');
    assert.equal(await sala(''), null);
    assert.equal(await sala(null), null);
    assert.equal(await sala(T3), null, 'La otra clínica no la usa');
    assert.deepEqual(await sala(T9, -5), {error:'fecha'}, 'No sirve para consultar otros días');
    assert.deepEqual((await sala(T9)).pacientes, [], 'Quien no ha llegado no aparece');

    // La hora la pone el servidor aunque el equipo mande otra.
    await db.exec("UPDATE public.citas SET llegada_at = '2001-01-01' WHERE id = 1");
    const v = await sala(T9);
    assert.deepEqual(v.clinica, {nombre:'Clínica Centro', logo_url:'logo.png'});
    assert.equal(v.pacientes.length, 1);
    assert.deepEqual(Object.keys(v.pacientes[0]).sort(), ['consulta_at','especialidad','hora','id','llegada_at','medico','paciente']);
    assert.equal(v.pacientes[0].paciente, 'Ana María De la Cruz');
    assert.equal(v.pacientes[0].medico, 'Dra. Rivas');
    assert.equal(v.pacientes[0].especialidad, 'Pediatría');
    assert.equal(v.pacientes[0].hora, '09:30');
    assert(Math.abs(Date.parse(v.ahora) - Date.parse(v.pacientes[0].llegada_at)) < 60000);
    assert(!/PRIVADO|SECRETA/.test(JSON.stringify(v)), 'Ni motivo ni identificación');

    await db.exec('UPDATE public.citas SET consulta_at = now() WHERE id = 1');
    assert((await sala(T9)).pacientes[0].consulta_at);
    // Quitar la llegada también quita la consulta.
    await db.exec('UPDATE public.citas SET llegada_at = NULL WHERE id = 1');
    assert.equal((await uno('SELECT consulta_at FROM public.citas WHERE id = 1')).consulta_at, null);
    // Atendido: sale de la lista y cuenta.
    await db.exec("UPDATE public.citas SET llegada_at = now() WHERE id = 1; UPDATE public.citas SET consulta_at = now() WHERE id = 1; UPDATE public.citas SET estado = 'completada' WHERE id = 1");
    const fin = await sala(T9);
    assert.deepEqual([fin.pacientes.length, fin.atendidos, Number(fin.promedio_seg)], [0, 1, 0]);
    // Reprogramar limpia la llegada.
    await db.exec('UPDATE public.citas SET llegada_at = now() WHERE id = 2; UPDATE public.citas SET fecha = current_date + 1 WHERE id = 2');
    assert.equal((await uno('SELECT llegada_at FROM public.citas WHERE id = 2')).llegada_at, null);

    // El visitante anónimo puede llamar a la función, pero no leer las tablas.
    await db.exec('SET ROLE anon');
    assert.equal((await sala(T9)).clinica.nombre, 'Clínica Centro');
    assert.equal(Number((await uno('SELECT count(*) AS n FROM public.citas')).n), 0);
    assert.equal(Number((await uno('SELECT count(*) AS n FROM public.clinicas')).n), 0);
    console.log('OK: sala de espera SQL — enlace por clínica, datos mínimos, hora del servidor y reprogramación.');
  } finally { await db.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
