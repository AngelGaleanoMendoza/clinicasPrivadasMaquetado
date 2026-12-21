// Sala de espera (migracion_sala_espera.sql): el enlace público devuelve solo a
// quienes ya llegaron hoy a esa clínica y no abre nada más; recepción mueve a los
// pacientes de su clínica y de ninguna otra; y nada de esto toca el historial del
// expediente. Ejecutar con PGLITE_MODULE apuntando a @electric-sql/pglite si no
// está instalado aquí.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const leer = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const migracion = leer('migracion_sala_espera.sql');
const T9 = 'K7QM4XTP9RWD', T3 = 'b'.repeat(48);   // el código corto y un enlace largo de antes
const RIVAS = '00000000-0000-0000-0000-000000000001', SOTO = '00000000-0000-0000-0000-000000000002';

(async () => {
  const db = new PGlite();
  const uno = async (sql, p) => (await db.query(sql, p)).rows[0];
  const sala = async (token, dias = 0, logo = null) => (await uno('SELECT public.sala_espera_publica($1, current_date + $2::int, $3) AS r', [token, dias, logo])).r;
  const mover = async (cita, paso) => (await uno('SELECT public.sala_espera_mover($1, $2) AS r', [cita, paso])).r;
  const nombres = async () => (await sala(T9)).pacientes.map(x => [x.paciente, x.consulta_at ? 'consulta' : 'espera']);
  // Actúa como un usuario con sesión de esa clínica (RLS incluida).
  const como = async (clinica, fn) => {
    await db.exec(`SET test.clinica = '${clinica}'; SET ROLE authenticated`);
    try { return await fn(); } finally { await db.exec("RESET ROLE; SET test.clinica = ''"); }
  };
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated;
      CREATE FUNCTION public.is_superadmin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
      CREATE FUNCTION public.get_my_clinica_id() RETURNS bigint LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.clinica', true), '')::bigint $$;
      CREATE TABLE public.clinicas (id bigint PRIMARY KEY, nombre text, logo_url text);
      CREATE TABLE public.profiles (id uuid PRIMARY KEY, nombre text, clinica_id bigint);
      CREATE TABLE public.pacientes (id bigint PRIMARY KEY, clinica_id bigint, nombre text, apellidos text, identificacion text);
      CREATE TABLE public.citas (id bigserial PRIMARY KEY, clinica_id bigint, paciente_id bigint, medico_id uuid, fecha date, hora time, motivo text, estado text DEFAULT 'pendiente');
      CREATE TABLE public.historial (id bigserial PRIMARY KEY, op text);
      CREATE FUNCTION public.anotar() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN INSERT INTO public.historial (op) VALUES (TG_OP); RETURN NEW; END $$;
      CREATE TRIGGER trg_historial_citas AFTER INSERT OR UPDATE OR DELETE ON public.citas FOR EACH ROW EXECUTE FUNCTION public.anotar();
      ALTER TABLE public.citas ENABLE ROW LEVEL SECURITY; ALTER TABLE public.clinicas ENABLE ROW LEVEL SECURITY;
      CREATE POLICY citas_clinica ON public.citas USING (public.is_superadmin() OR clinica_id = public.get_my_clinica_id());
      GRANT USAGE ON SCHEMA public TO anon, authenticated;
      GRANT SELECT ON public.citas, public.clinicas TO anon; GRANT SELECT, UPDATE ON public.citas TO authenticated;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;   -- como Supabase
      INSERT INTO public.clinicas VALUES (9, 'Clínica Centro', 'data:image/png;base64,LOGO'), (3, 'Clínica Norte', NULL);
      INSERT INTO public.profiles VALUES ('${RIVAS}', 'Dra. Rivas', 9), ('${SOTO}', 'Dr. Soto', 9);
      INSERT INTO public.pacientes VALUES (1, 9, 'Ana María', 'De la Cruz', '001-SECRETA'), (2, 9, 'Luis', 'Mora', 'x'), (3, 3, 'Otra', 'Clínica', 'x'), (4, 9, 'Rosa', NULL, 'x');
      INSERT INTO public.citas (clinica_id, paciente_id, medico_id, fecha, hora, motivo) VALUES
        (9, 1, '${RIVAS}', current_date, '09:30', 'MOTIVO PRIVADO'), (9, 2, '${RIVAS}', current_date, '10:00', 'x'),
        (3, 3, NULL, current_date, '08:00', 'x'), (9, 4, '${SOTO}', current_date, '11:00', 'x');
    `);
    // Repetible, y también sobre lo que dejaron las versiones anteriores del archivo: tiempos
    // en citas, funciones con otra firma y la tabla con la clave en la cita sola (así quedó en
    // producción y «Llegó» fallaba con «no unique or exclusion constraint…»).
    await db.exec(`ALTER TABLE public.citas ADD COLUMN llegada_at timestamptz, ADD COLUMN consulta_at timestamptz;
      CREATE FUNCTION public.sala_espera_horas() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
      CREATE TRIGGER sala_espera_horas BEFORE UPDATE ON public.citas FOR EACH ROW EXECUTE FUNCTION public.sala_espera_horas();
      CREATE FUNCTION public.sala_espera_publica(p_token text, p_fecha date) RETURNS jsonb LANGUAGE sql AS $$ SELECT NULL::jsonb $$;
      CREATE TABLE public.sala_espera_visitas (cita_id BIGINT PRIMARY KEY REFERENCES public.citas(id) ON DELETE CASCADE,
        clinica_id BIGINT NOT NULL REFERENCES public.clinicas(id) ON DELETE CASCADE, fecha DATE NOT NULL,
        llegada_at TIMESTAMPTZ NOT NULL DEFAULT now(), consulta_at TIMESTAMPTZ);`);
    let r;
    for(let i = 0; i < 2; i++) r = await db.exec(migracion);
    assert.deepEqual(Object.values(r[r.length - 1].rows[0]).map(Number), [2, 1, 1, 1, 2]);
    assert.equal(Number((await uno("SELECT count(*) AS n FROM information_schema.columns WHERE table_name = 'citas' AND column_name IN ('llegada_at', 'consulta_at')")).n), 0);
    await db.exec(`UPDATE public.profiles SET especialidad = 'Pediatría' WHERE nombre = 'Dra. Rivas';
      UPDATE public.clinicas SET sala_espera_token = CASE id WHEN 9 THEN '${T9}' ELSE '${T3}' END; TRUNCATE public.historial;`);

    // ── El enlace ──
    assert.equal(await sala(T9), null, 'Con la opción apagada el enlace no devuelve nada');
    await db.exec('UPDATE public.clinicas SET sala_espera = true WHERE id = 9');
    for(const malo of ['c'.repeat(48), '', null, T3, T9.slice(0, 11), T9.toLowerCase(), '%'.repeat(12)]) assert.equal(await sala(malo), null, 'Clave ' + malo);
    for(const dias of [-5, -2, 2, 30]) { const e = await sala(T9, dias); assert.deepEqual([e.error, Object.keys(e).sort().join()], ['fecha', 'ahora,error'], 'No sirve para consultar otros días'); }
    assert.deepEqual((await sala(T9)).pacientes, [], 'Quien no ha llegado no aparece');

    // ── Recepción mueve a los pacientes de su clínica ──
    await como(9, async () => {
      const v = await mover(1, 'llego');
      assert.deepEqual(Object.keys(v).sort(), ['cita_id', 'clinica_id', 'consulta_at', 'fecha', 'llegada_at']);
      assert(Math.abs(Date.now() - Date.parse(v.llegada_at)) < 60000, 'La hora la pone el servidor');
      assert.equal((await mover(1, 'llego')).llegada_at, v.llegada_at, 'Marcar dos veces no reinicia la espera');
      await assert.rejects(mover(3, 'llego'), /ya no está abierta/, 'La cita de otra clínica no existe para este usuario');
      await assert.rejects(mover(1, 'otro'), /Paso desconocido/);
      await assert.rejects(db.query("INSERT INTO public.sala_espera_visitas (cita_id, clinica_id, fecha) VALUES (3, 3, current_date)"), /row-level security/);
    });
    await como(3, async () => {
      assert.equal(Number((await uno('SELECT count(*) AS n FROM public.sala_espera_visitas')).n), 0, 'No ve las visitas ajenas');
      await assert.rejects(mover(1, 'quitar'), /ya no está abierta/);
    });
    const v = await sala(T9);
    assert.equal(v.pacientes.length, 1);
    assert.deepEqual(Object.keys(v.pacientes[0]).sort(), ['consulta_at', 'especialidad', 'hora', 'id', 'llegada_at', 'medico', 'paciente']);
    const {paciente, medico, especialidad, hora} = v.pacientes[0];
    assert.deepEqual([paciente, medico, especialidad, hora], ['Ana María De la Cruz', 'Dra. Rivas', 'Pediatría', '09:30']);
    assert(!/PRIVADO|SECRETA/.test(JSON.stringify(v)), 'Ni motivo ni identificación');

    // El logo solo viaja cuando la pantalla lo pide; siempre va su huella, para saber si cambió.
    assert.deepEqual([v.clinica.nombre, v.clinica.logo_url], ['Clínica Centro', null]);
    assert.equal((await sala(T9, 0, 'pedir')).clinica.logo_url, 'data:image/png;base64,LOGO');
    assert.equal((await sala(T9, 0, v.clinica.logo)).clinica.logo_url, null, 'Ya lo tiene');
    await db.exec("UPDATE public.clinicas SET logo_url = 'https://x/nuevo.png' WHERE id = 9");
    const nuevo = await sala(T9, 0, v.clinica.logo);
    assert.equal(nuevo.clinica.logo_url, null, 'Ni siquiera al cambiar: la lista no espera por él'); assert.notEqual(nuevo.clinica.logo, v.clinica.logo);
    for(const vacio of ["''", 'NULL']) {
      await db.exec(`UPDATE public.clinicas SET logo_url = ${vacio} WHERE id = 9`);
      const sin = await sala(T9, 0, 'pedir'); assert.deepEqual([sin.clinica.logo, sin.clinica.logo_url], [null, null], 'Sin logo');
    }

    // Un televisor con la fecha corrida un día muestra lo mismo que recepción.
    for(const dias of [-1, 1]) assert.deepEqual((await sala(T9, dias)).pacientes.map(x => x.paciente), ['Ana María De la Cruz']);

    // ── En consulta: el último de cada médico ──
    await como(9, async () => {
      assert.equal((await mover(1, 'consulta')).consulta_at != null, true);
      await mover(2, 'llego'); await mover(4, 'llego'); await mover(4, 'consulta');
    });
    assert.deepEqual(await nombres(), [['Ana María De la Cruz', 'consulta'], ['Luis Mora', 'espera'], ['Rosa', 'consulta']]);
    await como(9, () => mover(2, 'consulta'));
    assert.deepEqual(await nombres(), [['Luis Mora', 'consulta'], ['Rosa', 'consulta']], 'Pasó otro con la misma doctora: el anterior deja la pantalla');
    await como(9, () => db.query("UPDATE public.citas SET estado = 'completada' WHERE id = 2"));
    assert.deepEqual(await nombres(), [['Rosa', 'consulta']], 'Al atender al segundo, el primero no reaparece');
    const fin = await sala(T9);
    assert.deepEqual([fin.atendidos, Number(fin.promedio_seg)], [1, 0]);
    await como(9, async () => {
      assert.equal((await mover(1, 'espera')).consulta_at, null, 'Regresar conserva la llegada');
      assert.equal(await mover(4, 'quitar'), null);
      await assert.rejects(mover(2, 'quitar'), /ya no está abierta/);
      // Otro equipo ya lo quitó: no se avisa de un cambio que no ocurrió.
      for(const paso of ['consulta', 'espera']) await assert.rejects(mover(4, paso), /ya no está en la sala de espera/);
    });
    assert.deepEqual(await nombres(), [['Ana María De la Cruz', 'espera']]);

    // Reprogramar: la llegada de otro día no cuenta, y al llegar de nuevo empieza de cero.
    await db.exec("UPDATE public.sala_espera_visitas SET fecha = current_date - 1, llegada_at = now() - interval '1 day', consulta_at = now() - interval '23 hours' WHERE cita_id = 1");
    assert.deepEqual(await nombres(), []);
    await como(9, async () => { for(const paso of ['consulta', 'espera']) await assert.rejects(mover(1, paso), /ya no está en la sala/); });
    const otra = await como(9, () => mover(1, 'llego'));
    assert.equal(otra.consulta_at, null); assert(Date.now() - Date.parse(otra.llegada_at) < 60000);
    // Desde otra clínica no se le puede ocupar el lugar a una cita ajena…
    await como(3, () => db.query('INSERT INTO public.sala_espera_visitas (cita_id, clinica_id, fecha) VALUES (4, 3, current_date)'));
    await como(9, async () => { assert.equal((await mover(4, 'llego')).clinica_id, 9); assert((await mover(4, 'consulta')).consulta_at); });
    assert.deepEqual(await nombres(), [['Ana María De la Cruz', 'espera'], ['Rosa', 'consulta']]);
    await como(9, () => mover(4, 'quitar'));
    // Sin médico asignado no se sabe si es el mismo: salen los dos, y el viejo se retira solo.
    await db.exec(`INSERT INTO public.citas (id, clinica_id, paciente_id, fecha, hora) VALUES (71, 9, 2, current_date, '12:00'), (72, 9, 4, current_date, '12:10')`);
    await como(9, async () => { for(const c of [71, 72]) { await mover(c, 'llego'); await mover(c, 'consulta'); } });
    assert.deepEqual(await nombres(), [['Ana María De la Cruz', 'espera'], ['Luis Mora', 'consulta'], ['Rosa', 'consulta']]);
    await db.exec("UPDATE public.sala_espera_visitas SET consulta_at = now() - interval '31 minutes' WHERE cita_id = 71");
    assert.deepEqual(await nombres(), [['Ana María De la Cruz', 'espera'], ['Rosa', 'consulta']]);
    await db.exec('DELETE FROM public.citas WHERE id IN (71, 72)');
    // …ni sacar el nombre de un paciente de otra clínica con una cita propia a su nombre.
    await db.exec(`UPDATE public.clinicas SET sala_espera = true WHERE id = 3;
      INSERT INTO public.citas (clinica_id, paciente_id, fecha, hora) VALUES (3, 1, current_date, '08:30');`);
    await como(3, async () => { await mover(3, 'llego'); await mover(5, 'llego'); });
    assert.deepEqual((await sala(T3)).pacientes.map(x => x.paciente), ['Otra Clínica']);
    // Cancelada o eliminada: sale sola.
    await db.exec("TRUNCATE public.historial; UPDATE public.citas SET estado = 'completada' WHERE id = 2; UPDATE public.citas SET estado = 'cancelada' WHERE id = 1");
    assert.deepEqual(await nombres(), []);
    await db.exec('DELETE FROM public.citas WHERE id = 1');
    assert.equal(Number((await uno('SELECT count(*) AS n FROM public.sala_espera_visitas WHERE cita_id = 1')).n), 0);

    // Nada de esto llena el historial del expediente: solo los tres cambios reales de citas.
    assert.deepEqual((await db.query('SELECT op FROM public.historial ORDER BY id')).rows.map(x => x.op), ['UPDATE', 'UPDATE', 'DELETE']);

    // ── El visitante anónimo solo puede llamar a la función del enlace ──
    await db.exec('SET ROLE anon');
    assert.equal((await sala(T9)).clinica.nombre, 'Clínica Centro');
    for(const t of ['citas', 'clinicas']) assert.equal(Number((await uno(`SELECT count(*) AS n FROM public.${t}`)).n), 0);
    await assert.rejects(db.query('SELECT * FROM public.sala_espera_visitas'), /permission denied/);
    await assert.rejects(mover(4, 'llego'), /permission denied/);
    await db.exec('RESET ROLE');

    // rls_setup.sql protege la tabla con la misma política.
    // En una base que ya lo tiene, el archivo completo se detiene con un aviso claro y no cambia nada.
    await db.exec("CREATE POLICY profiles_select ON public.profiles FOR SELECT USING (true)");
    const mia = async () => (await uno("SELECT pg_get_functiondef('public.get_my_clinica_id()'::regprocedure) AS d")).d;
    const antes = await mia();
    await assert.rejects(db.exec(leer('rls_setup.sql')), /ya tiene la instalación inicial/);
    assert.equal(await mia(), antes);
    const bloque = /DO \$\$\s*DECLARE t TEXT;\s*BEGIN\s*FOREACH t IN ARRAY ARRAY\['catalogo_examenes'[\s\S]*?END \$\$;/.exec(leer('rls_setup.sql'));
    assert(bloque && bloque[0].includes('sala_espera_visitas'));
    await db.exec(bloque[0]);
    assert(Number((await uno('SELECT count(*) AS n FROM public.sala_espera_visitas WHERE clinica_id = 9')).n) > 0);
    await como(3, async () => assert.deepEqual((await db.query('SELECT DISTINCT clinica_id FROM public.sala_espera_visitas')).rows, [{clinica_id:3}]));
    console.log('OK: sala de espera SQL — enlace por clínica, datos mínimos, logo una vez, un paciente por médico y sin tocar el historial.');
  } finally { await db.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
