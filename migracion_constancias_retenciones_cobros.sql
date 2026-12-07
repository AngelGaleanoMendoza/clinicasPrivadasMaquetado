BEGIN;

ALTER TABLE public.venta_cobros
  ADD COLUMN IF NOT EXISTS numero_retencion_1 text CHECK (numero_retencion_1 IS NULL OR
    (retencion_ir_1 > 0 AND length(numero_retencion_1) BETWEEN 1 AND 40
     AND btrim(numero_retencion_1) <> '' AND numero_retencion_1 !~ '[<>[:cntrl:]]')),
  ADD COLUMN IF NOT EXISTS numero_retencion_2 text CHECK (numero_retencion_2 IS NULL OR
    (retencion_ir_2 > 0 AND length(numero_retencion_2) BETWEEN 1 AND 40
     AND btrim(numero_retencion_2) <> '' AND numero_retencion_2 !~ '[<>[:cntrl:]]'));

CREATE OR REPLACE FUNCTION public.registrar_cobro_cliente_con_constancias(p_cobro jsonb, p_descripcion text)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  empresa bigint := (p_cobro->>'clinica_id')::bigint;
  factura bigint := (p_cobro->>'venta_id')::bigint;
  numero_1 text := nullif(btrim(p_cobro->>'numero_retencion_1'), '');
  numero_2 text := nullif(btrim(p_cobro->>'numero_retencion_2'), '');
  anterior public.venta_cobros%ROWTYPE;
  id_cobro bigint;
BEGIN
  PERFORM 1 FROM public.ventas WHERE id = factura AND clinica_id = empresa FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La venta no está disponible.'; END IF;

  SELECT * INTO anterior FROM public.venta_cobros
    WHERE venta_id = factura AND clinica_id = empresa AND solicitud_cobro = (p_cobro->>'solicitud_cobro')::uuid;
  IF FOUND THEN
    IF anterior.numero_retencion_1 IS DISTINCT FROM numero_1 OR anterior.numero_retencion_2 IS DISTINCT FROM numero_2 THEN
      RAISE EXCEPTION 'Este cobro ya se registró con otros números de constancia.';
    END IF;
    RETURN anterior.id;
  END IF;

  id_cobro := public.registrar_cobro_cliente(p_cobro, p_descripcion);
  UPDATE public.venta_cobros SET numero_retencion_1 = numero_1, numero_retencion_2 = numero_2
    WHERE id = id_cobro AND clinica_id = empresa;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se pudieron guardar los números de constancia.'; END IF;
  RETURN id_cobro;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_cobro_cliente_con_constancias(jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_cobro_cliente_con_constancias(jsonb,text) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT to_regprocedure('public.registrar_cobro_cliente_con_constancias(jsonb,text)') IS NOT NULL AS constancias_cobros_listas;
