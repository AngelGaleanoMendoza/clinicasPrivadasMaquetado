// migracion_numero_venta_anulada.sql en un PostgreSQL real (PGlite): el número
// de factura es único entre las ventas vigentes y el de una anulada se reutiliza.
// Ejecutar con PGLITE_MODULE apuntando a @electric-sql/pglite.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const root = path.resolve(__dirname, '..');
const migracion = fs.readFileSync(path.join(root, 'migracion_numero_venta_anulada.sql'), 'utf8');
const contabilidad = fs.readFileSync(path.join(root, 'migracion_contabilidad.sql'), 'utf8');

(async () => {
  const db = new PGlite();
  await db.exec(`CREATE TABLE public.ventas (id bigserial PRIMARY KEY, clinica_id bigint NOT NULL, numero text NOT NULL, estado text NOT NULL DEFAULT 'registrada');
    CREATE UNIQUE INDEX idx_ventas_numero ON public.ventas(clinica_id, numero);
    INSERT INTO public.ventas (clinica_id, numero, estado) VALUES (9, 'F-0100', 'anulada');`);
  // Antes: el número de la anulada no se puede volver a usar.
  await assert.rejects(db.query(`INSERT INTO public.ventas (clinica_id, numero) VALUES (9, 'F-0100')`), /idx_ventas_numero/);
  // La migración se puede ejecutar dos veces.
  for(let i = 0; i < 2; i++) {
    const res = await db.exec(migracion.replace(/NOTIFY pgrst, 'reload schema';/, ''));
    assert.equal(res.at(-1).rows[0].numero_de_anuladas_libre, true);
  }
  await db.query(`INSERT INTO public.ventas (clinica_id, numero) VALUES (9, 'F-0100')`);
  await assert.rejects(db.query(`INSERT INTO public.ventas (clinica_id, numero) VALUES (9, 'F-0100')`), /idx_ventas_numero/, 'Dos vigentes con el mismo número, no');
  await db.query(`INSERT INTO public.ventas (clinica_id, numero) VALUES (3, 'F-0100')`);   // otra empresa
  // Anular la nueva libera otra vez el número; y una anulada no puede "revivir" si el número ya está ocupado.
  await db.query(`UPDATE public.ventas SET estado = 'anulada' WHERE clinica_id = 9 AND estado = 'registrada'`);
  await db.query(`INSERT INTO public.ventas (clinica_id, numero) VALUES (9, 'F-0100')`);
  await assert.rejects(db.query(`UPDATE public.ventas SET estado = 'registrada' WHERE id = 1`), /idx_ventas_numero/);
  const { rows } = await db.query(`SELECT count(*)::int AS n FROM public.ventas WHERE clinica_id = 9 AND numero = 'F-0100'`);
  assert.equal(rows[0].n, 3);
  // Intercambio de números entre dos ventas vigentes (4843 ↔ 4844), en el orden de la app.
  const { rows:[a] } = await db.query(`INSERT INTO public.ventas (clinica_id, numero) VALUES (9, '4844') RETURNING id`);
  const { rows:[b] } = await db.query(`INSERT INTO public.ventas (clinica_id, numero) VALUES (9, '4843') RETURNING id`);
  await assert.rejects(db.query(`UPDATE public.ventas SET numero = '4843' WHERE id = $1`, [a.id]), /idx_ventas_numero/, 'Directo no se puede');
  await db.query(`UPDATE public.ventas SET numero = '4843~' || id WHERE id = $1`, [b.id]);
  await db.query(`UPDATE public.ventas SET numero = '4843' WHERE id = $1`, [a.id]);
  await db.query(`UPDATE public.ventas SET numero = '4844' WHERE id = $1`, [b.id]);
  const { rows:cruzados } = await db.query(`SELECT id, numero FROM public.ventas WHERE id IN ($1, $2) ORDER BY id`, [a.id, b.id]);
  assert.deepEqual(cruzados.map(x => x.numero), ['4843', '4844'], 'Con un número provisional el intercambio pasa');
  // Números repetidos permitidos (migracion_numero_venta_repetido.sql), repetible.
  const repetido = fs.readFileSync(path.join(root, 'migracion_numero_venta_repetido.sql'), 'utf8');
  for(let i = 0; i < 2; i++) {
    const res = await db.exec(repetido.replace(/NOTIFY pgrst, 'reload schema';/, ''));
    assert.equal(res.at(-1).rows[0].numeros_repetidos_permitidos, true);
  }
  await db.query(`INSERT INTO public.ventas (clinica_id, numero) VALUES (9, '4843')`);
  const { rows:[{ n }] } = await db.query(`SELECT count(*)::int n FROM public.ventas WHERE clinica_id = 9 AND numero = '4843' AND estado <> 'anulada'`);
  assert.equal(n, 2, 'Dos ventas vigentes pueden compartir número');
  assert.equal((await db.query(`SELECT count(*)::int n FROM pg_indexes WHERE indexname = 'idx_ventas_numero'`)).rows[0].n, 1, 'El índice sigue para buscar');
  // Volver a correr la migración de anuladas no vuelve a exigir números únicos.
  const res = await db.exec(migracion.replace(/NOTIFY pgrst, 'reload schema';/, ''));
  assert.equal(res.at(-1).rows[0].numero_de_anuladas_libre, true);
  await db.query(`INSERT INTO public.ventas (clinica_id, numero) VALUES (9, '4843')`);
  // Las instalaciones nuevas crean el índice ya así.
  assert.match(contabilidad, /CREATE INDEX IF NOT EXISTS idx_ventas_numero ON public\.ventas\(clinica_id, numero\);/);
  await db.close();
  console.log('OK: número de una venta anulada reutilizable, intercambio con número provisional y números repetidos permitidos sin volver a exigir unicidad.');
})().catch(e => { console.error(e); process.exit(1); });
