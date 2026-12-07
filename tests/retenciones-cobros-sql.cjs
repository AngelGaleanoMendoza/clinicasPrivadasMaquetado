const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');

const leer = archivo => fs.readFileSync(path.join(__dirname, '..', archivo), 'utf8');
const contabilidad = leer('migracion_contabilidad.sql');
const migracion = leer('migracion_retenciones_cobros.sql');
const constancias = leer('migracion_constancias_retenciones_cobros.sql');
const definicion = tabla => contabilidad.match(new RegExp('CREATE TABLE IF NOT EXISTS public\\.' + tabla + ' \\([\\s\\S]*?\\n\\);'))[0];

(async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE TABLE public.clinicas (id bigint PRIMARY KEY);
      CREATE TABLE public.clientes_comerciales (id bigint PRIMARY KEY);
      ${definicion('ventas')}
      ${definicion('venta_cobros')}
      CREATE TABLE public.finanzas (
        id bigserial PRIMARY KEY, clinica_id bigint, tipo text, categoria text, descripcion text NOT NULL,
        monto numeric(14,2), fecha date, metodo_pago text, referencia text, creado_por text
      );
      INSERT INTO public.clinicas VALUES (9), (3);
      INSERT INTO public.ventas (id, clinica_id, numero, fecha, total) VALUES
        (1, 9, 'A', '2026-11-01', 500), (2, 3, 'B', '2026-11-01', 500), (3, 9, 'C', '2026-11-01', 500);
      INSERT INTO public.venta_cobros (venta_id, clinica_id, fecha, monto) VALUES (1, 9, '2026-11-01', 490);
      GRANT SELECT, INSERT, UPDATE, DELETE ON public.ventas, public.venta_cobros, public.finanzas TO authenticated;
      GRANT USAGE ON SEQUENCE public.venta_cobros_id_seq, public.finanzas_id_seq TO authenticated;
      ALTER TABLE public.ventas ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.venta_cobros ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.finanzas ENABLE ROW LEVEL SECURITY;
      CREATE POLICY empresa ON public.ventas TO authenticated USING (clinica_id = 9);
      CREATE POLICY empresa ON public.venta_cobros TO authenticated USING (clinica_id = 9);
      CREATE POLICY empresa ON public.finanzas TO authenticated USING (clinica_id = 9);
    `);
    for(let i = 0; i < 2; i++) {
      const resultados = await db.exec(migracion);
      assert.equal(resultados.at(-1).rows[0].retenciones_cobros_listas, true);
      const actualizacion = await db.exec(constancias);
      assert.equal(actualizacion.at(-1).rows[0].constancias_cobros_listas, true);
    }
    await db.exec('SET ROLE authenticated;');
    const base = {
      venta_id: 1, clinica_id: 9, fecha: '2026-11-05', monto: 0, retencion_ir_1: 0, retencion_ir_2: 10,
      metodo_pago: 'transferencia', numero_recibo: 'R-01', solicitud_cobro: '00000000-0000-4000-8000-000000000001'
    };
    const guardar = (cobro, descripcion = 'Cobro venta') =>
      db.query('SELECT public.registrar_cobro_cliente($1::jsonb, $2) AS id', [JSON.stringify(cobro), descripcion]);
    const primero = await guardar(base);
    assert.deepEqual((await guardar(base)).rows, primero.rows);
    assert.deepEqual((await db.query('SELECT monto, retencion_ir_2, finanzas_id FROM public.venta_cobros ORDER BY id')).rows, [
      { monto: '490.00', retencion_ir_2: '0.00', finanzas_id: null },
      { monto: '0.00', retencion_ir_2: '10.00', finanzas_id: null }
    ]);
    await assert.rejects(guardar({ ...base, solicitud_cobro:'00000000-0000-4000-8000-000000000002' }), /superan el saldo/);
    await assert.rejects(guardar({ ...base, venta_id:2, clinica_id:3 }), /venta no está disponible/);
    const mixto = { ...base, venta_id:3, monto:140, retencion_ir_1:2, retencion_ir_2:3 };
    await assert.rejects(guardar({ ...mixto, retencion_ir_1:-1 }), /venta_cobros_monto_check/);
    await assert.rejects(guardar(mixto, null), /descripcion/);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.finanzas')).rows[0].n, 0);
    const { rows:[{id}] } = await guardar(mixto);
    const { rows } = await db.query(`
      SELECT c.numero_recibo, c.monto, c.retencion_ir_1, c.retencion_ir_2, f.monto AS ingreso
      FROM public.venta_cobros c JOIN public.finanzas f ON f.id = c.finanzas_id WHERE c.id = $1
    `, [id]);
    assert.deepEqual(rows, [{ numero_recibo:'R-01', monto:'140.00', retencion_ir_1:'2.00', retencion_ir_2:'3.00', ingreso:'140.00' }]);
    const guardarConstancias = cobro => db.query(
      'SELECT public.registrar_cobro_cliente_con_constancias($1::jsonb, $2) AS id', [JSON.stringify(cobro), 'Cobro con constancia']
    );
    const conNumeros = { ...mixto, numero_retencion_1:'000042', numero_retencion_2:' R2-000083 ',
      solicitud_cobro:'00000000-0000-4000-8000-000000000003' };
    const guardado = await guardarConstancias(conNumeros);
    assert.deepEqual((await guardarConstancias(conNumeros)).rows, guardado.rows);
    assert.deepEqual((await db.query('SELECT numero_retencion_1, numero_retencion_2 FROM public.venta_cobros WHERE id = $1', [guardado.rows[0].id])).rows,
      [{ numero_retencion_1:'000042', numero_retencion_2:'R2-000083' }]);
    await assert.rejects(guardarConstancias({ ...conNumeros, numero_retencion_1:'000043' }), /otros números de constancia/);
    const otro = { ...conNumeros, solicitud_cobro:'00000000-0000-4000-8000-000000000004' };
    for (const cambios of [{ retencion_ir_1:0 }, { retencion_ir_2:0 }, { numero_retencion_1:'x'.repeat(41) },
      { numero_retencion_1:'mal<texto' }, { numero_retencion_2:'mal\ntexto' }]) {
      await assert.rejects(guardarConstancias({ ...otro, ...cambios }), /violates check constraint/);
    }
    await assert.rejects(guardarConstancias({ ...otro, venta_id:2, clinica_id:3 }), /venta no está disponible/);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.finanzas')).rows[0].n, 2);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.venta_cobros')).rows[0].n, 4);
    const una = await guardarConstancias({ ...otro, monto:0, retencion_ir_1:0, numero_retencion_1:'   ' });
    assert.deepEqual((await db.query('SELECT numero_retencion_1, numero_retencion_2, finanzas_id FROM public.venta_cobros WHERE id = $1', [una.rows[0].id])).rows,
      [{ numero_retencion_1:null, numero_retencion_2:'R2-000083', finanzas_id:null }]);
  } finally {
    await db.close();
  }
  console.log('OK: retenciones por tasa, constancias opcionales, saldo, cobros solo retenidos, reintentos, atomicidad y aislamiento por empresa.');
})().catch(e => { console.error(e); process.exitCode = 1; });
