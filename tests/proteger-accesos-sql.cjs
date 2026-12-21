// Proteger accesos (migracion_proteger_accesos.sql): un empleado no puede cambiarse
// de clínica, de rol ni de permisos, ni tocar a sus compañeros; una cuenta creada por
// el registro público no alcanza los archivos de pacientes; y lo que la aplicación
// hace de verdad (entrar, administrar usuarios, subir archivos) sigue igual.
// Ejecutar con PGLITE_MODULE apuntando a @electric-sql/pglite si no está instalado aquí.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const leer = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const migracion = leer('migracion_proteger_accesos.sql');
const setup = leer('rls_setup.sql');
const U = n => `00000000-0000-4000-8000-00000000000${n}`;
const SUPER = {sub:U(1), email:'jefe@x.test'}, ANA = {sub:U(2), email:'ana@x.test'}, EVA = {sub:U(3), email:'Eva@x.test'}, EXTRANO = {sub:U(9), email:'nadie@x.test'};

(async () => {
  const db = new PGlite();
  // Una petición de la aplicación: su propia transacción, con rol y usuario de la sesión.
  const como = (u, sql, rol = 'authenticated') => db.transaction(async tx => {
    await tx.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({role:rol, ...u})]);
    await tx.exec('SET LOCAL ROLE ' + rol);
    return (await tx.query(sql)).rows;
  });
  const niega = (u, sql, porque) => assert.rejects(como(u, sql), /Solo el Super Admin|row-level security/, porque);
  try {
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; CREATE SCHEMA storage; GRANT USAGE ON SCHEMA auth, storage, public TO anon, authenticated, service_role;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
      CREATE TABLE auth.users (id uuid, email text);
      CREATE TABLE storage.objects (id serial, bucket_id text, name text); ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      CREATE TABLE public.profiles (id uuid PRIMARY KEY, nombre text, rol text, email text, clinica_id bigint, permisos jsonb, bloqueado boolean DEFAULT false,
        intentos_fallidos int DEFAULT 0, ultimo_acceso timestamptz, firma_url text, updated_at timestamptz);
      CREATE TABLE public.pacientes (id serial, clinica_id bigint, nombre text);
      ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY; ALTER TABLE public.pacientes ENABLE ROW LEVEL SECURITY;
      GRANT ALL ON ALL TABLES IN SCHEMA public, storage TO authenticated, service_role; GRANT ALL ON ALL SEQUENCES IN SCHEMA public, storage TO authenticated;
      INSERT INTO public.profiles (id, nombre, rol, email, clinica_id, permisos) VALUES ('${U(1)}', 'Jefe', 'superadmin', 'jefe@x.test', NULL, NULL),
        ('${U(2)}', 'Ana', 'recepcion', 'ana@x.test', 9, '["citas"]'),
        -- Su id todavía no coincide con el de Auth: se la reconoce por el correo.
        ('${U(7)}', 'Dra. Eva', 'medico', 'eva@x.test', 9, '["notas"]'), ('${U(4)}', 'Otro', 'medico', 'otro@x.test', 3, NULL);
      INSERT INTO auth.users VALUES ('${U(1)}', 'jefe@x.test'), ('${U(2)}', 'ana@x.test'), ('${U(3)}', 'eva@x.test'), ('${U(4)}', 'otro@x.test');
      INSERT INTO public.pacientes (clinica_id, nombre) VALUES (9, 'De la 9'), (3, 'De la 3');
      INSERT INTO storage.objects (bucket_id, name) VALUES ('Pacientes', '1.jpg'), ('Pacientes', 'firmas/eva.png');
      CREATE FUNCTION public.tocar() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at := clock_timestamp(); RETURN NEW; END $$;
      CREATE TRIGGER modificado BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.tocar();
    `);
    // Las funciones y políticas de siempre, tal como están en rls_setup.sql.
    const trozo = (a, b) => { const i = setup.indexOf(a); assert(i >= 0, a); return setup.slice(i, setup.indexOf(b, i)); };
    await db.exec(trozo('CREATE OR REPLACE FUNCTION public.get_my_clinica_id()', '-- PASO 2'));
    await db.exec(trozo('CREATE POLICY "profiles_insert"', '\n') + trozo('CREATE POLICY "profiles_delete"', '\n')
      + trozo('-- 8.2 — Ver el propio perfil', '-- 8.4') + trozo('CREATE POLICY "pacientes_leer" ON storage', '-- La LECTURA se deja')
      + trozo('CREATE POLICY "pacientes_clinica" ON public.pacientes', '\n\n'));

    // El hueco existía de verdad: sin la migración, Ana se pasa a la clínica 3.
    await db.exec('BEGIN'); await db.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify(ANA)]); await db.exec('SET LOCAL ROLE authenticated');
    await db.exec(`UPDATE public.profiles SET clinica_id = 3 WHERE id = '${U(2)}'`);
    assert.deepEqual((await db.query('SELECT nombre FROM public.pacientes')).rows, [{nombre:'De la 3'}]);
    assert.equal((await db.query('SELECT name FROM storage.objects')).rows.length, 2);
    await db.exec('ROLLBACK');

    let r;
    for(let i = 0; i < 2; i++) r = await db.exec(migracion);
    assert.deepEqual(r[r.length - 1].rows, [{candado_usuarios:1, politicas_usuarios:4, politicas_archivos:4, otras_politicas:'ninguna', usuarios_sin_cuenta:0, super_admins:'Jefe'}]);

    const comprobar = async () => {
      // ── Lo que ya no se puede ──
      for(const cambio of ['clinica_id = 4', "rol = 'admin'", `permisos = '["finanzas"]'`, "email = 'jefe@x.test'", `id = '${U(8)}'`, "rol = 'superadmin', email = 'jefe@x.test'", "firma_url = 'x'", "nombre = 'Dra. Ana'"])
        await niega(ANA, `UPDATE public.profiles SET ${cambio} WHERE id = '${U(2)}'`, cambio);
      await niega(ANA, `INSERT INTO public.profiles (id, nombre, rol, clinica_id) VALUES ('${U(8)}', 'x', 'admin', 9)`);
      await niega(ANA, `INSERT INTO public.profiles (id, rol) VALUES ('${U(2)}', 'admin') ON CONFLICT (id) DO UPDATE SET rol = 'admin'`);
      await niega(EXTRANO, `INSERT INTO public.profiles (id, nombre, rol, clinica_id) VALUES ('${U(9)}', 'x', 'medico', 9)`);
    };
    await comprobar();
    for(const sql of [`UPDATE public.profiles SET bloqueado = true WHERE email = 'eva@x.test' RETURNING 1`, `DELETE FROM public.profiles WHERE email = 'eva@x.test' RETURNING 1`])
      assert.deepEqual(await como(ANA, sql), [], 'No alcanza a sus compañeros');
    assert.deepEqual(await como(ANA, 'SELECT nombre FROM public.pacientes'), [{nombre:'De la 9'}]);
    for(const sql of ['SELECT name FROM storage.objects', 'DELETE FROM storage.objects RETURNING name', "UPDATE storage.objects SET name = 'y' RETURNING name"])
      assert.deepEqual(await como(EXTRANO, sql), [], 'Una cuenta sin clínica no toca los archivos');
    await niega(EXTRANO, "INSERT INTO storage.objects (bucket_id, name) VALUES ('Pacientes', 'x')");

    // ── Lo que la aplicación hace de verdad ──
    for(const [u, id] of [[ANA, 2], [EVA, 7]]) {
      assert.equal((await como(u, `UPDATE public.profiles SET intentos_fallidos = 0, bloqueado = false WHERE id = '${U(id)}' RETURNING 1 AS ok`)).length, 1);
      assert.equal((await como(u, `UPDATE public.profiles SET ultimo_acceso = now() WHERE id = '${U(id)}' RETURNING 1 AS ok`)).length, 1);
      assert.equal((await como(u, 'SELECT nombre FROM public.profiles')).length, 2, 'Sigue viendo al personal de su clínica');
      assert.equal((await como(u, "INSERT INTO storage.objects (bucket_id, name) VALUES ('Pacientes', '2.jpg') RETURNING name")).length, 1);
      assert.equal((await como(u, "DELETE FROM storage.objects WHERE name = '2.jpg' RETURNING name")).length, 1);
    }
    assert.equal((await como(SUPER, `UPDATE public.profiles SET rol = 'medico', clinica_id = 3, permisos = '[]', nombre = 'Ana B.', email = 'ana@x.test' WHERE id = '${U(2)}' RETURNING rol`))[0].rol, 'medico');
    assert.equal((await como(SUPER, `INSERT INTO public.profiles (id, nombre, rol, email, clinica_id) VALUES ('${U(5)}', 'Nueva', 'recepcion', 'n@x.test', 9) RETURNING 1 AS ok`)).length, 1);
    assert.equal((await como(SUPER, `DELETE FROM public.profiles WHERE id = '${U(5)}' RETURNING 1 AS ok`)).length, 1);
    assert.equal((await como(SUPER, "INSERT INTO storage.objects (bucket_id, name) VALUES ('Pacientes', 'logo.png') RETURNING name")).length, 1);
    assert.equal((await como({}, "UPDATE public.profiles SET nombre = 'Desde el servidor' WHERE email = 'otro@x.test' RETURNING 1 AS ok", 'service_role')).length, 1);
    await db.exec(`UPDATE public.profiles SET id = '${U(3)}' WHERE id = '${U(7)}'`);   // recuperacion_auth.sql, bloque 5, desde el SQL Editor

    // El candado vale aunque alguien vuelva a crear la política abierta de antes.
    await db.exec(`DROP POLICY profiles_update ON public.profiles; CREATE POLICY profiles_update ON public.profiles FOR UPDATE USING (true) WITH CHECK (true);
      DROP POLICY profiles_insert ON public.profiles; CREATE POLICY profiles_insert ON public.profiles FOR INSERT WITH CHECK (true);
      CREATE POLICY vieja ON storage.objects FOR ALL USING (true);`);
    await comprobar();
    r = await db.exec(migracion);
    assert.equal(r[r.length - 1].rows[0].otras_politicas, 'objects: vieja', 'La verificación delata reglas creadas a mano');

    // rls_setup.sql lleva lo mismo, para las instalaciones nuevas.
    const cuerpo = migracion.slice(migracion.indexOf('-- 1. ¿La sesión'), migracion.indexOf('-- Verificación:')).trim();
    assert(setup.trim().endsWith(cuerpo), 'rls_setup.sql y la migración deben ir iguales');
    console.log('OK: proteger accesos — clínica, rol, permisos, compañeros y archivos; y los usos reales intactos.');
  } finally { await db.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
