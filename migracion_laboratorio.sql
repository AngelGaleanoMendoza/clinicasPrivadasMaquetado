BEGIN;

-- La visita, el paciente y la clínica deben corresponder incluso en una restauración.
CREATE UNIQUE INDEX IF NOT EXISTS lab_paciente_clinica ON public.pacientes (clinica_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS lab_visita_paciente ON public.citas (clinica_id,paciente_id,id);
CREATE TABLE IF NOT EXISTS public.laboratorio_solicitudes (
  id bigserial PRIMARY KEY,
  clinica_id bigint NOT NULL REFERENCES public.clinicas(id) ON DELETE CASCADE,
  paciente_id bigint NOT NULL,
  cita_id bigint NOT NULL,
  fecha_solicitud date NOT NULL,
  tipo_examen text NOT NULL CHECK (length(btrim(tipo_examen)) BETWEEN 1 AND 160),
  solicitud_uid uuid NOT NULL DEFAULT gen_random_uuid(),
  UNIQUE (clinica_id,solicitud_uid), UNIQUE (clinica_id,id),
  FOREIGN KEY (clinica_id,paciente_id) REFERENCES public.pacientes(clinica_id,id) ON DELETE CASCADE,
  FOREIGN KEY (clinica_id,paciente_id,cita_id) REFERENCES public.citas(clinica_id,paciente_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS public.laboratorio_muestras (
  id bigserial PRIMARY KEY, clinica_id bigint NOT NULL, solicitud_id bigint NOT NULL,
  fecha_muestra date NOT NULL,
  tipo_muestra text NOT NULL CHECK (length(btrim(tipo_muestra)) BETWEEN 1 AND 160),
  muestra_uid uuid NOT NULL DEFAULT gen_random_uuid(), UNIQUE (clinica_id,muestra_uid),
  FOREIGN KEY (clinica_id,solicitud_id) REFERENCES public.laboratorio_solicitudes(clinica_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS lab_visitas ON public.laboratorio_solicitudes(clinica_id,paciente_id,cita_id);
CREATE INDEX IF NOT EXISTS lab_muestras_peticion ON public.laboratorio_muestras(clinica_id,solicitud_id,fecha_muestra);

-- El respaldo conserva los IDs originales para mantener sus referencias.
-- Una inserción ordinaria ya adelantó la secuencia con nextval.
CREATE OR REPLACE FUNCTION public.sincronizar_ids_laboratorio()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE secuencia regclass; maximo bigint; ultimo bigint; usada boolean;
BEGIN
  secuencia := pg_get_serial_sequence(TG_RELID::regclass::text, 'id')::regclass;
  SELECT max(id) INTO maximo FROM filas_insertadas;
  IF maximo IS NULL OR maximo <= coalesce(pg_sequence_last_value(secuencia),0) THEN RETURN NULL; END IF;

  -- Solo un respaldo con IDs adelantados entra aquí. El DDL toma el bloqueo
  -- de la secuencia antes de releerla, incluso frente a otras restauraciones.
  EXECUTE format('ALTER SEQUENCE %s CACHE 1', secuencia);
  EXECUTE format('SELECT last_value, is_called FROM %s', secuencia) INTO ultimo,usada;
  IF ultimo < maximo OR (ultimo=maximo AND NOT usada) THEN
    EXECUTE format('ALTER SEQUENCE %s RESTART WITH %s', secuencia, maximo + 1);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.sincronizar_ids_laboratorio() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS sincronizar_ids_laboratorio ON public.laboratorio_solicitudes;
CREATE TRIGGER sincronizar_ids_laboratorio AFTER INSERT ON public.laboratorio_solicitudes
  REFERENCING NEW TABLE AS filas_insertadas FOR EACH STATEMENT EXECUTE FUNCTION public.sincronizar_ids_laboratorio();
DROP TRIGGER IF EXISTS sincronizar_ids_laboratorio ON public.laboratorio_muestras;
CREATE TRIGGER sincronizar_ids_laboratorio AFTER INSERT ON public.laboratorio_muestras
  REFERENCING NEW TABLE AS filas_insertadas FOR EACH STATEMENT EXECUTE FUNCTION public.sincronizar_ids_laboratorio();

CREATE OR REPLACE FUNCTION public.permite_laboratorio(p_clinica bigint, p_permisos text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT FROM public.clinicas c WHERE c.id=p_clinica
      AND coalesce(c.tipo,'clinica') NOT IN ('empresa_medica','veterinaria','farmacia')
  ) AND (public.is_superadmin() OR (p_clinica=public.get_my_clinica_id() AND coalesce((
    SELECT CASE WHEN jsonb_typeof(to_jsonb(p)->'permisos')='array' THEN (to_jsonb(p)->'permisos') ?| p_permisos
      ELSE ('examenes'=ANY(p_permisos) AND p.rol IN ('medico','medico_admin','admin','odontologo','optometrista','oftalmologo','dermatologo'))
        OR ('exportar'=ANY(p_permisos) AND p.rol IN ('medico_admin','admin'))
        OR ('finanzas'=ANY(p_permisos) AND p.rol='farmaceutico') END
    FROM public.profiles p WHERE p.clinica_id=p_clinica AND
      (p.id=auth.uid() OR lower(p.email)=lower(nullif(auth.jwt()->>'email','')))
    ORDER BY (p.id=auth.uid()) DESC NULLS LAST LIMIT 1
  ), false)));
$$;
REVOKE ALL ON FUNCTION public.permite_laboratorio(bigint,text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.permite_laboratorio(bigint,text[]) TO authenticated;

ALTER TABLE public.laboratorio_solicitudes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.laboratorio_muestras ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lab_lectura ON public.laboratorio_solicitudes;
CREATE POLICY lab_lectura ON public.laboratorio_solicitudes FOR SELECT TO authenticated
  USING (public.permite_laboratorio(clinica_id, ARRAY['examenes','finanzas','exportar']));
DROP POLICY IF EXISTS lab_lectura ON public.laboratorio_muestras;
CREATE POLICY lab_lectura ON public.laboratorio_muestras FOR SELECT TO authenticated
  USING (public.permite_laboratorio(clinica_id, ARRAY['examenes','exportar']));
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['laboratorio_solicitudes','laboratorio_muestras'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS lab_alta ON public.%I', t);
    EXECUTE format('CREATE POLICY lab_alta ON public.%I FOR INSERT TO authenticated
      WITH CHECK (public.permite_laboratorio(clinica_id, ARRAY[''examenes'']))', t);
    EXECUTE format('DROP POLICY IF EXISTS lab_actualizar ON public.%I', t);
    EXECUTE format('CREATE POLICY lab_actualizar ON public.%I FOR UPDATE TO authenticated
      USING (public.permite_laboratorio(clinica_id, ARRAY[''examenes'']))
      WITH CHECK (public.permite_laboratorio(clinica_id, ARRAY[''examenes'']))', t);
    EXECUTE format('DROP POLICY IF EXISTS lab_eliminar ON public.%I', t);
    EXECUTE format('CREATE POLICY lab_eliminar ON public.%I FOR DELETE TO authenticated USING (public.is_superadmin())', t);
  END LOOP;
END $$;
REVOKE ALL ON public.laboratorio_solicitudes,public.laboratorio_muestras FROM PUBLIC, anon, authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.laboratorio_solicitudes,public.laboratorio_muestras TO authenticated;
GRANT USAGE,SELECT ON SEQUENCE public.laboratorio_solicitudes_id_seq,public.laboratorio_muestras_id_seq TO authenticated;

-- El historial es de altas. Una restauración puede reenviar las mismas filas.
CREATE OR REPLACE FUNCTION public.validar_solicitud_laboratorio()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'La petición ya está registrada.'; END IF;
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.citas c WHERE c.id=NEW.cita_id AND c.paciente_id=NEW.paciente_id
    AND c.clinica_id=NEW.clinica_id AND c.fecha<=NEW.fecha_solicitud
    AND coalesce(c.estado,'') NOT IN ('cancelada','no_asistio') FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Verifica el paciente, el estado y la fecha de la visita.'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS validar_solicitud_laboratorio ON public.laboratorio_solicitudes;
CREATE TRIGGER validar_solicitud_laboratorio BEFORE INSERT OR UPDATE ON public.laboratorio_solicitudes
  FOR EACH ROW EXECUTE FUNCTION public.validar_solicitud_laboratorio();
CREATE OR REPLACE FUNCTION public.validar_visita_con_laboratorio()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT FROM public.laboratorio_solicitudes s WHERE s.clinica_id=NEW.clinica_id AND s.cita_id=NEW.id
    AND (NEW.estado IN ('cancelada','no_asistio') OR NEW.fecha>s.fecha_solicitud)) THEN
    RAISE EXCEPTION 'La visita tiene actividad de laboratorio. Revisa su fecha y estado.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.validar_visita_con_laboratorio() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS validar_visita_con_laboratorio ON public.citas;
CREATE TRIGGER validar_visita_con_laboratorio BEFORE UPDATE OF fecha,estado ON public.citas
  FOR EACH ROW WHEN ((NEW.fecha,NEW.estado) IS DISTINCT FROM (OLD.fecha,OLD.estado))
  EXECUTE FUNCTION public.validar_visita_con_laboratorio();
CREATE OR REPLACE FUNCTION public.validar_muestra_laboratorio()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW IS DISTINCT FROM OLD THEN RAISE EXCEPTION 'La muestra ya está registrada.'; END IF;
  IF NOT EXISTS (SELECT FROM public.laboratorio_solicitudes s WHERE s.id=NEW.solicitud_id
    AND s.clinica_id=NEW.clinica_id AND s.fecha_solicitud<=NEW.fecha_muestra) THEN
    RAISE EXCEPTION 'La muestra debe corresponder a una petición de la clínica con fecha igual o anterior.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS validar_muestra_laboratorio ON public.laboratorio_muestras;
CREATE TRIGGER validar_muestra_laboratorio BEFORE INSERT OR UPDATE ON public.laboratorio_muestras
  FOR EACH ROW EXECUTE FUNCTION public.validar_muestra_laboratorio();

ALTER TABLE public.factura_items
  ADD COLUMN IF NOT EXISTS laboratorio_solicitud_id bigint REFERENCES public.laboratorio_solicitudes(id),
  ADD COLUMN IF NOT EXISTS laboratorio_vigente boolean NOT NULL DEFAULT false;
-- Conserva los tipos de servicio ya admitidos por la instalación.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT conname,pg_get_expr(conbin,conrelid) AS regla FROM pg_constraint
    WHERE conrelid='public.factura_items'::regclass AND contype='c'
      AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.factura_items'::regclass AND attname='tipo')]
      AND pg_get_expr(conbin,conrelid) ~ '''(consulta|producto|servicio|procedimiento|examen)'''
      AND pg_get_expr(conbin,conrelid) NOT LIKE '%laboratorio%'
  LOOP
    EXECUTE format('ALTER TABLE public.factura_items DROP CONSTRAINT %I', r.conname);
    EXECUTE format('ALTER TABLE public.factura_items ADD CONSTRAINT %I CHECK (tipo IN (''examen'',''laboratorio'') OR (%s)) NOT VALID', r.conname,r.regla);
  END LOOP;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS lab_una_factura_vigente ON public.factura_items(laboratorio_solicitud_id)
  WHERE laboratorio_solicitud_id IS NOT NULL AND laboratorio_vigente;

CREATE OR REPLACE FUNCTION public.validar_linea_laboratorio()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE f public.facturas%ROWTYPE;
BEGIN
  IF TG_OP='UPDATE' AND OLD.laboratorio_solicitud_id IS NOT NULL
    AND (NEW.tipo IS DISTINCT FROM 'laboratorio' OR OLD.factura_id IS DISTINCT FROM NEW.factura_id
      OR (NEW.laboratorio_solicitud_id IS NOT NULL AND NEW.laboratorio_solicitud_id<>OLD.laboratorio_solicitud_id)) THEN
    RAISE EXCEPTION 'La petición facturada pertenece a la línea original.';
  END IF;
  IF NEW.laboratorio_solicitud_id IS NULL THEN
    -- El borrado del paciente desvincula la línea. Su respaldo puede restaurarse
    -- con la cabecera anonimizada y los mismos importes.
    IF NEW.tipo='laboratorio' AND NOT EXISTS (
      SELECT FROM public.facturas cab WHERE cab.id=NEW.factura_id AND cab.paciente_id IS NULL AND cab.cita_id IS NULL
        AND ((TG_OP='UPDATE' AND OLD.tipo='laboratorio' AND OLD.factura_id=NEW.factura_id)
          OR public.permite_laboratorio(cab.clinica_id,ARRAY['exportar']))
    ) THEN
      RAISE EXCEPTION 'Selecciona la petición de laboratorio.';
    END IF;
    NEW.laboratorio_vigente := false;
    RETURN NEW;
  END IF;
  SELECT * INTO f FROM public.facturas WHERE id=NEW.factura_id FOR SHARE;
  IF NEW.tipo IS DISTINCT FROM 'laboratorio' OR NEW.cantidad IS DISTINCT FROM 1 OR NOT EXISTS (
    SELECT FROM public.laboratorio_solicitudes s WHERE s.id=NEW.laboratorio_solicitud_id
      AND s.clinica_id=f.clinica_id AND s.paciente_id=f.paciente_id AND s.cita_id=f.cita_id
  ) THEN RAISE EXCEPTION 'La línea debe cobrar una petición de la misma clínica, paciente y visita.'; END IF;
  IF current_user='authenticated' AND NOT public.permite_laboratorio(f.clinica_id,ARRAY['finanzas']) THEN
    RAISE EXCEPTION 'Se requiere permiso de Finanzas.' USING ERRCODE='42501';
  END IF;
  NEW.laboratorio_vigente := coalesce(f.estado, 'pendiente') NOT IN ('anulada','cancelada');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS validar_linea_laboratorio ON public.factura_items;
CREATE TRIGGER validar_linea_laboratorio BEFORE INSERT OR UPDATE ON public.factura_items
  FOR EACH ROW EXECUTE FUNCTION public.validar_linea_laboratorio();
CREATE OR REPLACE FUNCTION public.actualizar_factura_laboratorio()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- Revalida contexto y vigencia de las líneas contra la cabecera recién guardada.
  UPDATE public.factura_items SET laboratorio_solicitud_id=CASE
      WHEN NEW.paciente_id IS NULL AND NEW.cita_id IS NULL THEN NULL ELSE laboratorio_solicitud_id END
    WHERE factura_id=NEW.id AND laboratorio_solicitud_id IS NOT NULL;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS actualizar_factura_laboratorio ON public.facturas;
CREATE TRIGGER actualizar_factura_laboratorio AFTER UPDATE OF estado,paciente_id,cita_id,clinica_id ON public.facturas
  FOR EACH ROW WHEN ((NEW.estado,NEW.paciente_id,NEW.cita_id,NEW.clinica_id) IS DISTINCT FROM
                     (OLD.estado,OLD.paciente_id,OLD.cita_id,OLD.clinica_id))
  EXECUTE FUNCTION public.actualizar_factura_laboratorio();
-- Guardar cabecera y líneas juntas impide dejar facturas vacías si otro equipo
-- ya facturó alguna de las peticiones al mismo tiempo.
ALTER TABLE public.factura_items
  ADD COLUMN IF NOT EXISTS porcentaje_clinica numeric(5,2),
  ADD COLUMN IF NOT EXISTS monto_clinica numeric(12,2);

CREATE OR REPLACE FUNCTION public.facturar_examenes_laboratorio(p_factura jsonb, p_lineas jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  cab public.facturas%ROWTYPE := jsonb_populate_record(NULL::public.facturas, p_factura);
  id_factura bigint;
  total_factura numeric;
BEGIN
  IF NOT public.permite_laboratorio(cab.clinica_id, ARRAY['finanzas']) THEN
    RAISE EXCEPTION 'Se requiere permiso de Finanzas en la clínica.';
  END IF;
  IF jsonb_typeof(p_lineas) IS DISTINCT FROM 'array' OR cab.fecha IS NULL OR cab.cita_id IS NULL
    OR cab.paciente_id IS NULL OR nullif(trim(cab.numero),'') IS NULL THEN
    RAISE EXCEPTION 'Indica el paciente, la visita y las líneas de la factura.';
  END IF;
  IF NOT EXISTS (SELECT FROM jsonb_array_elements(p_lineas) x WHERE x->>'tipo'='laboratorio')
    OR EXISTS (SELECT FROM jsonb_populate_recordset(NULL::public.factura_items, p_lineas) x
      WHERE x.tipo IS NULL OR x.tipo NOT IN ('consulta','procedimiento','examen','laboratorio','servicio','producto')
        OR x.cantidad IS NULL OR x.cantidad<=0 OR x.cantidad::text IN ('NaN','Infinity')
        OR x.precio_unitario IS NULL OR x.precio_unitario<0 OR x.precio_unitario::text IN ('NaN','Infinity')
        OR (x.tipo='laboratorio' AND (x.precio_unitario=0 OR x.inventario_id IS NOT NULL))
        OR (x.inventario_id IS NOT NULL AND NOT EXISTS
          (SELECT FROM public.inventario i WHERE i.id=x.inventario_id AND i.clinica_id=cab.clinica_id))) THEN
    RAISE EXCEPTION 'Revisa las líneas de la factura y los precios de los exámenes.';
  END IF;
  SELECT sum(round(x.cantidad*x.precio_unitario,2)) INTO total_factura
    FROM jsonb_populate_recordset(NULL::public.factura_items, p_lineas) x;
  INSERT INTO public.facturas (clinica_id, numero, paciente_id, paciente_nombre, cita_id, fecha, estado,
                              subtotal, impuesto_pct, impuesto, total, notas)
    VALUES (cab.clinica_id, cab.numero, cab.paciente_id, cab.paciente_nombre, cab.cita_id, cab.fecha, 'pendiente',
            total_factura, 0, 0, total_factura, cab.notas) RETURNING id INTO id_factura;
  INSERT INTO public.factura_items (factura_id, descripcion, tipo, cantidad, precio_unitario, subtotal, inventario_id,
                                   porcentaje_clinica, monto_clinica, laboratorio_solicitud_id)
    SELECT id_factura, coalesce(s.tipo_examen, x.descripcion), x.tipo, x.cantidad, x.precio_unitario,
           round(x.cantidad*x.precio_unitario,2), x.inventario_id, x.porcentaje_clinica, x.monto_clinica, x.laboratorio_solicitud_id
    FROM jsonb_populate_recordset(NULL::public.factura_items, p_lineas) x
    LEFT JOIN public.laboratorio_solicitudes s ON s.id=x.laboratorio_solicitud_id;
  RETURN id_factura;
END;
$$;
REVOKE ALL ON FUNCTION public.facturar_examenes_laboratorio(jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.facturar_examenes_laboratorio(jsonb,jsonb) TO authenticated;

ALTER TABLE public.finanzas ADD COLUMN IF NOT EXISTS factura_id bigint REFERENCES public.facturas(id) ON DELETE CASCADE;
ALTER TABLE public.inventario_movimientos ADD COLUMN IF NOT EXISTS factura_id bigint REFERENCES public.facturas(id) ON DELETE CASCADE;

-- Un cobro de laboratorio incluye en la misma transacción las salidas de los
-- productos que pudieran acompañar al examen en una factura mixta.
CREATE OR REPLACE FUNCTION public.cobrar_examenes_laboratorio(p_factura bigint,p_metodo text,p_fecha date,p_creado_por text)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  cab public.facturas%ROWTYPE;
  producto record;
BEGIN
  SELECT * INTO cab FROM public.facturas WHERE id=p_factura FOR UPDATE;
  IF NOT FOUND OR NOT public.permite_laboratorio(cab.clinica_id,ARRAY['finanzas'])
    OR NOT EXISTS (SELECT FROM public.factura_items WHERE factura_id=p_factura AND tipo='laboratorio') THEN
    RAISE EXCEPTION 'Factura de laboratorio no disponible.';
  END IF;
  IF cab.estado='pagada' AND EXISTS (SELECT FROM public.finanzas WHERE clinica_id=cab.clinica_id AND factura_id=cab.id AND categoria='factura')
    THEN RETURN false;
  END IF;
  IF cab.estado IS DISTINCT FROM 'pendiente' OR p_fecha IS NULL OR p_metodo IS NULL
    OR p_metodo NOT IN ('efectivo','tarjeta','transferencia','cheque','otro') THEN
    RAISE EXCEPTION 'Verifica el estado de la factura, la fecha y la forma de pago.';
  END IF;
  IF to_regclass('public.reparto_servicios') IS NOT NULL AND EXISTS
    (SELECT FROM public.clinicas c WHERE c.id=cab.clinica_id AND (to_jsonb(c)->>'balance_modo') IS DISTINCT FROM 'manual') THEN
    UPDATE public.factura_items i SET porcentaje_clinica=r.porcentaje_clinica
      FROM public.reparto_servicios r WHERE r.clinica_id=cab.clinica_id AND i.factura_id=cab.id
      AND i.tipo=r.tipo AND i.porcentaje_clinica IS NULL;
  END IF;
  FOR producto IN SELECT inventario_id,sum(cantidad) AS cantidad FROM public.factura_items
    WHERE factura_id=cab.id AND inventario_id IS NOT NULL GROUP BY inventario_id ORDER BY inventario_id LOOP
    UPDATE public.inventario SET stock_actual=stock_actual-producto.cantidad WHERE id=producto.inventario_id
      AND clinica_id=cab.clinica_id AND stock_actual>=producto.cantidad;
    IF NOT FOUND THEN RAISE EXCEPTION 'Existencia insuficiente para cobrar el producto %.',producto.inventario_id; END IF;
    INSERT INTO public.inventario_movimientos (clinica_id,inventario_id,tipo,cantidad,motivo,fecha,factura_id)
      VALUES (cab.clinica_id,producto.inventario_id,'salida',producto.cantidad,'factura:'||coalesce(cab.numero,cab.id::text),p_fecha,cab.id);
  END LOOP;
  INSERT INTO public.finanzas (clinica_id,tipo,categoria,descripcion,monto,fecha,metodo_pago,referencia,factura_id,creado_por)
    VALUES (cab.clinica_id,'ingreso','factura','Pago factura '||coalesce(cab.numero,cab.id::text)||' — '||coalesce(cab.paciente_nombre,''),
            cab.total,p_fecha,p_metodo,cab.numero,cab.id,p_creado_por);
  UPDATE public.facturas SET estado='pagada' WHERE id=cab.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se pudo actualizar el estado de la factura.'; END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.cobrar_examenes_laboratorio(bigint,text,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cobrar_examenes_laboratorio(bigint,text,date,text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT to_regclass('public.laboratorio_muestras') IS NOT NULL AS laboratorio_listo,
       to_regprocedure('public.facturar_examenes_laboratorio(jsonb,jsonb)') IS NOT NULL
         AND to_regprocedure('public.cobrar_examenes_laboratorio(bigint,text,date,text)') IS NOT NULL AS facturacion_lista;
