-- Sala de espera: pantalla aparte (sala-espera.html) con los pacientes en espera.
-- Cada clínica la activa o no desde Configuración. Se puede repetir sin riesgo.
--
-- La pantalla no inicia sesión: se abre con un enlace secreto por clínica y solo
-- puede llamar a sala_espera_publica(), que devuelve nombre, médico, especialidad,
-- estado y horas de quienes ya llegaron. Ningún otro dato queda al alcance.

ALTER TABLE public.clinicas ADD COLUMN IF NOT EXISTS sala_espera       BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.clinicas ADD COLUMN IF NOT EXISTS sala_espera_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS clinicas_sala_espera_token_unico
  ON public.clinicas (sala_espera_token) WHERE sala_espera_token IS NOT NULL;

ALTER TABLE public.citas    ADD COLUMN IF NOT EXISTS llegada_at  TIMESTAMPTZ;
ALTER TABLE public.citas    ADD COLUMN IF NOT EXISTS consulta_at TIMESTAMPTZ;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS especialidad TEXT;

-- La hora de llegada la pone el servidor (el reloj de cada equipo puede estar mal),
-- y una cita que pasa a otro día empieza sin llegada: si no, aparecería en espera
-- desde el día anterior.
CREATE OR REPLACE FUNCTION public.sala_espera_horas()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.fecha IS DISTINCT FROM OLD.fecha THEN
    NEW.llegada_at := NULL;
    NEW.consulta_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.llegada_at IS NOT NULL AND OLD.llegada_at IS NULL THEN NEW.llegada_at := now(); END IF;
  IF NEW.consulta_at IS NOT NULL AND OLD.consulta_at IS NULL THEN NEW.consulta_at := now(); END IF;
  IF NEW.llegada_at IS NULL THEN NEW.consulta_at := NULL; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS sala_espera_horas ON public.citas;
CREATE TRIGGER sala_espera_horas BEFORE UPDATE OF fecha, llegada_at, consulta_at ON public.citas
  FOR EACH ROW EXECUTE FUNCTION public.sala_espera_horas();

-- p_fecha es la fecha local de la pantalla (el servidor trabaja en UTC). Solo se
-- acepta la de hoy con un día de margen: el enlace no sirve para ver otros días.
CREATE OR REPLACE FUNCTION public.sala_espera_publica(p_token text, p_fecha date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  cl record;
BEGIN
  IF length(coalesce(p_token, '')) < 32 THEN RETURN NULL; END IF;
  SELECT c.id, c.nombre, c.logo_url INTO cl
  FROM public.clinicas c WHERE c.sala_espera_token = p_token AND c.sala_espera;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_fecha IS NULL OR p_fecha NOT BETWEEN current_date - 1 AND current_date + 1 THEN
    RETURN jsonb_build_object('error', 'fecha');
  END IF;

  RETURN jsonb_build_object(
    'clinica', jsonb_build_object('nombre', cl.nombre, 'logo_url', cl.logo_url),
    'ahora', now(),
    'pacientes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', c.id,
               'paciente', btrim(concat_ws(' ', p.nombre, p.apellidos)),
               'medico', pr.nombre,
               'especialidad', nullif(btrim(coalesce(pr.especialidad, '')), ''),
               'hora', left(c.hora::text, 5),
               'llegada_at', c.llegada_at,
               'consulta_at', c.consulta_at) ORDER BY c.llegada_at, c.id)
      FROM public.citas c
      JOIN public.pacientes p ON p.id = c.paciente_id
      LEFT JOIN public.profiles pr ON pr.id::text = c.medico_id::text AND pr.clinica_id = c.clinica_id
      WHERE c.clinica_id = cl.id AND c.fecha = p_fecha
        AND c.estado IN ('pendiente', 'confirmada') AND c.llegada_at IS NOT NULL), '[]'::jsonb),
    'atendidos', (SELECT count(*) FROM public.citas c
      WHERE c.clinica_id = cl.id AND c.fecha = p_fecha AND c.estado = 'completada'),
    'promedio_seg', (SELECT round(avg(extract(epoch FROM c.consulta_at - c.llegada_at)))
      FROM public.citas c
      WHERE c.clinica_id = cl.id AND c.fecha = p_fecha
        AND c.estado IN ('pendiente', 'confirmada', 'completada') AND c.consulta_at IS NOT NULL)
  );
END $$;
REVOKE ALL ON FUNCTION public.sala_espera_publica(text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.sala_espera_publica(text, date) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- Verificación: deben salir 4 columnas, 1 disparador y 1 función.
SELECT
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
     AND (table_name, column_name) IN (('clinicas','sala_espera'), ('clinicas','sala_espera_token'),
                                       ('citas','llegada_at'), ('citas','consulta_at')))  AS columnas,
  (SELECT count(*) FROM pg_trigger WHERE tgname = 'sala_espera_horas')                    AS disparador,
  (SELECT count(*) FROM pg_proc WHERE proname = 'sala_espera_publica')                    AS funcion;
