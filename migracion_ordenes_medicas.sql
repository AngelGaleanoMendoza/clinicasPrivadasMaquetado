-- ============================================================
-- Órdenes médicas: laboratorio y estudios radiológicos.
--
-- - catalogo_examenes: el listado de pruebas de laboratorio y de estudios
--   radiológicos que hace CADA clínica (lo define la doctora o el
--   administrador, a mano o importando un Excel). Una prueba puede traer
--   método, valor de referencia, unidad, reactivo y, si es un perfil
--   (EGO, EGH, BHC…), sus parámetros.
-- - ordenes_medicas: la solicitud al paciente. Sus pruebas quedan copiadas
--   en `items` con el valor de referencia de ese momento, así cambiar el
--   catálogo después no altera una orden ya hecha. Los resultados se van
--   llenando campo por campo dentro de la misma orden.
--
-- Se puede ejecutar más de una vez sin daño. Ambas tablas llevan RLS:
-- cada clínica ve y escribe solo lo suyo.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.catalogo_examenes (
  id          BIGSERIAL PRIMARY KEY,
  clinica_id  BIGINT NOT NULL REFERENCES public.clinicas(id) ON DELETE CASCADE,
  tipo        TEXT NOT NULL DEFAULT 'laboratorio',
  categoria   TEXT NOT NULL DEFAULT 'General',      -- Química, Hematología, Rayos X…
  nombre      TEXT NOT NULL,
  metodo      TEXT,
  referencia  TEXT,                                  -- valores de referencia
  unidad      TEXT,
  reactivo    TEXT,
  parametros  JSONB NOT NULL DEFAULT '[]'::jsonb,    -- [{nombre, referencia, unidad}]
  orden       INTEGER NOT NULL DEFAULT 0,
  activo      BOOLEAN NOT NULL DEFAULT TRUE,
  creado_en   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'catalogo_examenes_tipo_check') THEN
    ALTER TABLE public.catalogo_examenes
      ADD CONSTRAINT catalogo_examenes_tipo_check CHECK (tipo IN ('laboratorio','radiologia'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_catalogo_examenes_clinica ON public.catalogo_examenes(clinica_id, tipo, categoria, orden, nombre);

CREATE TABLE IF NOT EXISTS public.ordenes_medicas (
  id                   BIGSERIAL PRIMARY KEY,
  clinica_id           BIGINT NOT NULL REFERENCES public.clinicas(id) ON DELETE CASCADE,
  paciente_id          BIGINT NOT NULL REFERENCES public.pacientes(id) ON DELETE CASCADE,
  cita_id              BIGINT REFERENCES public.citas(id) ON DELETE SET NULL,
  tipo                 TEXT NOT NULL DEFAULT 'laboratorio',
  fecha                DATE NOT NULL DEFAULT CURRENT_DATE,
  estado               TEXT NOT NULL DEFAULT 'solicitada',
  prioridad            TEXT NOT NULL DEFAULT 'normal',
  solicitante_nombre   TEXT,
  solicitante_codigo   TEXT,
  diagnostico          TEXT,                         -- indicación clínica / diagnóstico presuntivo
  notas                TEXT,
  items                JSONB NOT NULL DEFAULT '[]'::jsonb,
  resultado_fecha      DATE,
  creado_por           TEXT,
  creado_en            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actualizado_en       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ordenes_medicas_tipo_check') THEN
    ALTER TABLE public.ordenes_medicas
      ADD CONSTRAINT ordenes_medicas_tipo_check CHECK (tipo IN ('laboratorio','radiologia'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ordenes_medicas_estado_check') THEN
    ALTER TABLE public.ordenes_medicas
      ADD CONSTRAINT ordenes_medicas_estado_check CHECK (estado IN ('solicitada','en_proceso','completada','anulada'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ordenes_medicas_prioridad_check') THEN
    ALTER TABLE public.ordenes_medicas
      ADD CONSTRAINT ordenes_medicas_prioridad_check CHECK (prioridad IN ('normal','urgente'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_ordenes_medicas_clinica  ON public.ordenes_medicas(clinica_id, fecha DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_ordenes_medicas_paciente ON public.ordenes_medicas(paciente_id);

-- RLS: sin estas políticas las tablas quedarían abiertas a todas las clínicas.
ALTER TABLE public.catalogo_examenes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ordenes_medicas   ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "catalogo_examenes_clinica" ON public.catalogo_examenes;
CREATE POLICY "catalogo_examenes_clinica" ON public.catalogo_examenes
  FOR ALL TO authenticated
  USING (public.is_superadmin() OR clinica_id = public.get_my_clinica_id())
  WITH CHECK (public.is_superadmin() OR clinica_id = public.get_my_clinica_id());

DROP POLICY IF EXISTS "ordenes_medicas_clinica" ON public.ordenes_medicas;
CREATE POLICY "ordenes_medicas_clinica" ON public.ordenes_medicas
  FOR ALL TO authenticated
  USING (public.is_superadmin() OR clinica_id = public.get_my_clinica_id())
  WITH CHECK (public.is_superadmin() OR clinica_id = public.get_my_clinica_id());

-- Verificación: debe devolver dos filas, ambas con rls_activo = true.
SELECT c.relname AS tabla, c.relrowsecurity AS rls_activo
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('catalogo_examenes','ordenes_medicas')
ORDER BY c.relname;
