-- ============================================================
-- Sala de espera: pantalla aparte (sala-espera.html) con los pacientes en
-- espera, su médico, su especialidad y cuánto llevan esperando.
--
-- - Cada clínica la activa o no desde Configuración; nace apagada en todas.
-- - La pantalla no inicia sesión: se abre con un enlace secreto por clínica y
--   solo puede llamar a sala_espera_publica(). Ningún otro dato queda al alcance.
-- - Los tiempos van en su propia tabla y no en citas: cada cambio en citas se
--   anota en el historial del expediente, y «llegó» o «pasó a consulta» lo
--   llenarían de movimientos que no son clínicos.
--
-- Se puede ejecutar más de una vez sin daño.
-- ============================================================

-- 1. Interruptor y clave del enlace, por clínica.
ALTER TABLE public.clinicas ADD COLUMN IF NOT EXISTS sala_espera       BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.clinicas ADD COLUMN IF NOT EXISTS sala_espera_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS clinicas_sala_espera_token_unico
  ON public.clinicas (sala_espera_token) WHERE sala_espera_token IS NOT NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS especialidad TEXT;

-- 2. Cuándo llegó cada paciente y cuándo pasó a consulta.
-- La clínica va en la clave: así nadie de otra clínica puede ocupar el lugar de una cita ajena.
CREATE TABLE IF NOT EXISTS public.sala_espera_visitas (
  cita_id     BIGINT NOT NULL REFERENCES public.citas(id) ON DELETE CASCADE,
  clinica_id  BIGINT NOT NULL REFERENCES public.clinicas(id) ON DELETE CASCADE,
  fecha       DATE NOT NULL,          -- día de la cita al llegar: si se reprograma, deja de contar
  llegada_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  consulta_at TIMESTAMPTZ,
  CONSTRAINT sala_espera_visitas_pkey PRIMARY KEY (cita_id, clinica_id)
);
-- Si la tabla ya existía con otra clave (una versión previa usaba solo la cita), se pone al día.
ALTER TABLE public.sala_espera_visitas
  DROP CONSTRAINT IF EXISTS sala_espera_visitas_pkey,
  ADD CONSTRAINT sala_espera_visitas_pkey PRIMARY KEY (cita_id, clinica_id);
CREATE INDEX IF NOT EXISTS idx_sala_espera_visitas_dia ON public.sala_espera_visitas (clinica_id, fecha);

-- RLS: sin esta política la tabla quedaría abierta a todas las clínicas.
ALTER TABLE public.sala_espera_visitas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sala_espera_visitas_clinica" ON public.sala_espera_visitas;
CREATE POLICY "sala_espera_visitas_clinica" ON public.sala_espera_visitas
  FOR ALL TO authenticated
  USING (public.is_superadmin() OR clinica_id = public.get_my_clinica_id())
  WITH CHECK (public.is_superadmin() OR clinica_id = public.get_my_clinica_id());
REVOKE ALL ON public.sala_espera_visitas FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sala_espera_visitas TO authenticated;

-- 3. Lo que marca recepción. La hora la pone el servidor: el reloj de cada equipo
-- puede estar mal. Corre con los permisos de quien la llama, así que las
-- políticas de cada clínica siguen mandando.
CREATE OR REPLACE FUNCTION public.sala_espera_mover(p_cita bigint, p_paso text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  c record;
  v public.sala_espera_visitas;
BEGIN
  SELECT x.id, x.clinica_id, x.fecha INTO c FROM public.citas x
  WHERE x.id = p_cita AND x.estado IN ('pendiente', 'confirmada');
  IF NOT FOUND THEN RAISE EXCEPTION 'La cita ya no está abierta.'; END IF;

  IF p_paso = 'llego' THEN
    INSERT INTO public.sala_espera_visitas AS s (cita_id, clinica_id, fecha)
    VALUES (c.id, c.clinica_id, c.fecha)
    ON CONFLICT (cita_id, clinica_id) DO UPDATE SET fecha = excluded.fecha, llegada_at = now(), consulta_at = NULL
      WHERE s.fecha <> excluded.fecha;
  ELSIF p_paso = 'consulta' THEN
    UPDATE public.sala_espera_visitas SET consulta_at = now()
    WHERE cita_id = c.id AND clinica_id = c.clinica_id AND fecha = c.fecha AND consulta_at IS NULL;
  ELSIF p_paso = 'espera' THEN
    UPDATE public.sala_espera_visitas SET consulta_at = NULL WHERE cita_id = c.id AND clinica_id = c.clinica_id;
  ELSIF p_paso = 'quitar' THEN
    DELETE FROM public.sala_espera_visitas WHERE cita_id = c.id AND clinica_id = c.clinica_id;
  ELSE
    RAISE EXCEPTION 'Paso desconocido: %', p_paso;
  END IF;

  SELECT * INTO v FROM public.sala_espera_visitas WHERE cita_id = c.id AND clinica_id = c.clinica_id;
  -- Otro equipo lo quitó o reprogramó su cita: no se da por hecho un cambio que no ocurrió.
  IF p_paso IN ('consulta', 'espera') AND v.fecha IS DISTINCT FROM c.fecha THEN
    RAISE EXCEPTION 'El paciente ya no está en la sala de espera.';
  END IF;
  RETURN CASE WHEN v.cita_id IS NOT NULL THEN to_jsonb(v) END;
END $$;
REVOKE ALL ON FUNCTION public.sala_espera_mover(bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sala_espera_mover(bigint, text) TO authenticated;

-- 4. Lo único que puede ver la pantalla.
-- p_token: 12 letras y números al azar (60 bits), para poder escribirlo con el
-- control remoto y que nadie lo adivine.
-- p_fecha es su fecha local (el servidor trabaja en UTC); solo se acepta la de
-- hoy con un día de margen, para que el enlace no sirva para consultar otros días.
-- p_logo: el logo puede pesar varios MB y la pantalla pregunta cada pocos
-- segundos. Siempre va su huella; el logo entero, solo con p_logo = 'pedir'. Así
-- los pacientes no esperan por él y la pantalla lo pide una vez, o si cambia.
CREATE OR REPLACE FUNCTION public.sala_espera_publica(p_token text, p_fecha date, p_logo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cl record;
BEGIN
  IF length(coalesce(p_token, '')) < 12 THEN RETURN NULL; END IF;
  SELECT c.id, c.nombre, c.logo_url, CASE WHEN c.logo_url <> '' THEN md5(c.logo_url) END AS huella INTO cl
  FROM public.clinicas c WHERE c.sala_espera_token = p_token AND c.sala_espera;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_fecha IS NULL OR p_fecha NOT BETWEEN current_date - 1 AND current_date + 1 THEN
    RETURN jsonb_build_object('error', 'fecha', 'ahora', now());
  END IF;
  -- Un televisor con otra zona horaria pide ayer o mañana. Si para ese día no ha
  -- llegado nadie, vale el de la última llegada reciente, que es el de recepción.
  p_fecha := coalesce((SELECT v.fecha FROM public.sala_espera_visitas v
    WHERE v.clinica_id = cl.id AND v.fecha BETWEEN current_date - 1 AND current_date + 1
      AND v.llegada_at > now() - interval '6 hours'
    ORDER BY (v.fecha = p_fecha) DESC, v.llegada_at DESC LIMIT 1), p_fecha);

  RETURN jsonb_build_object(
    'clinica', jsonb_build_object('nombre', cl.nombre, 'logo', cl.huella,
      'logo_url', CASE WHEN p_logo = 'pedir' THEN nullif(cl.logo_url, '') END),
    'ahora', now(),
    -- En consulta solo cuenta el último que pasó con cada médico (aunque ya lo
    -- hayan atendido): si al anterior no lo marcaron como atendido, no se queda
    -- ocupando la pantalla ni vuelve a aparecer. Sin médico asignado no se sabe si
    -- es el mismo: salen todos los de la última media hora. Paciente y médico deben
    -- ser de la misma clínica: esta función no pasa por las políticas de cada tabla.
    'pacientes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', s.id,
               'paciente', btrim(concat_ws(' ', p.nombre, p.apellidos)),
               'medico', pr.nombre,
               'especialidad', nullif(btrim(coalesce(pr.especialidad, '')), ''),
               'hora', left(s.hora::text, 5),
               'llegada_at', s.llegada_at,
               'consulta_at', s.consulta_at) ORDER BY s.llegada_at, s.id)
      FROM (
        SELECT c.id, c.hora, c.estado, c.paciente_id, c.medico_id, c.clinica_id, v.llegada_at, v.consulta_at,
               row_number() OVER (PARTITION BY c.medico_id, v.consulta_at IS NULL
                                  ORDER BY v.consulta_at DESC, c.id DESC) AS puesto
        FROM public.sala_espera_visitas v
        JOIN public.citas c ON c.id = v.cita_id AND c.clinica_id = v.clinica_id AND c.fecha = v.fecha
        WHERE v.clinica_id = cl.id AND v.fecha = p_fecha
          AND c.estado IN ('pendiente', 'confirmada', 'completada')
      ) s
      JOIN public.pacientes p ON p.id = s.paciente_id AND p.clinica_id = s.clinica_id
      LEFT JOIN public.profiles pr ON pr.id::text = s.medico_id::text AND pr.clinica_id = s.clinica_id
      WHERE s.estado <> 'completada' AND (s.consulta_at IS NULL OR s.puesto = 1
        OR (s.medico_id IS NULL AND s.consulta_at > now() - interval '30 minutes'))), '[]'::jsonb),
    'atendidos', (SELECT count(*) FROM public.citas c
      WHERE c.clinica_id = cl.id AND c.fecha = p_fecha AND c.estado = 'completada'),
    'promedio_seg', (SELECT round(avg(extract(epoch FROM v.consulta_at - v.llegada_at)))
      FROM public.sala_espera_visitas v
      JOIN public.citas c ON c.id = v.cita_id AND c.clinica_id = v.clinica_id AND c.fecha = v.fecha
      WHERE v.clinica_id = cl.id AND v.fecha = p_fecha AND v.consulta_at IS NOT NULL
        AND c.estado IN ('pendiente', 'confirmada', 'completada'))
  );
END $$;
REVOKE ALL ON FUNCTION public.sala_espera_publica(text, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sala_espera_publica(text, date, text) TO anon, authenticated;

-- 5. Limpieza de la primera versión de este archivo, que guardaba los tiempos en
-- citas. Si nunca se ejecutó, estas líneas no hacen nada.
DROP TRIGGER  IF EXISTS sala_espera_horas ON public.citas;
DROP FUNCTION IF EXISTS public.sala_espera_horas();
DROP FUNCTION IF EXISTS public.sala_espera_publica(text, date);
ALTER TABLE public.citas DROP COLUMN IF EXISTS llegada_at, DROP COLUMN IF EXISTS consulta_at;

NOTIFY pgrst, 'reload schema';

-- Verificación: debe salir una fila con 2, 1, 1, 1 y 2.
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'clinicas'
     AND column_name IN ('sala_espera', 'sala_espera_token'))                                   AS columnas,
  (SELECT count(*) FROM pg_class WHERE oid = to_regclass('public.sala_espera_visitas')
     AND relrowsecurity)                                                                        AS tabla_protegida,
  (SELECT count(*) FROM pg_constraint WHERE conrelid = to_regclass('public.sala_espera_visitas')
     AND contype = 'p' AND cardinality(conkey) = 2)                                             AS clave_correcta,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public'
     AND policyname = 'sala_espera_visitas_clinica')                                            AS politica,
  (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
     AND proname IN ('sala_espera_mover', 'sala_espera_publica'))                               AS funciones;
