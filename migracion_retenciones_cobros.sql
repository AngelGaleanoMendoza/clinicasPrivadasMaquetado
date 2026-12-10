BEGIN;

ALTER TABLE public.venta_cobros
  ADD COLUMN IF NOT EXISTS numero_recibo text,
  ADD COLUMN IF NOT EXISTS retencion_ir_1 numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS retencion_ir_2 numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS solicitud_cobro uuid;

ALTER TABLE public.venta_cobros DROP CONSTRAINT IF EXISTS venta_cobros_monto_check;
ALTER TABLE public.venta_cobros ADD CONSTRAINT venta_cobros_monto_check
  CHECK (monto BETWEEN 0 AND 999999999999.99
         AND retencion_ir_1 BETWEEN 0 AND 999999999999.99
         AND retencion_ir_2 BETWEEN 0 AND 999999999999.99
         AND monto + retencion_ir_1 + retencion_ir_2 > 0);

CREATE UNIQUE INDEX IF NOT EXISTS idx_venta_cobros_solicitud
  ON public.venta_cobros (venta_id, solicitud_cobro) WHERE solicitud_cobro IS NOT NULL;

CREATE OR REPLACE FUNCTION public.registrar_cobro_cliente(p_cobro jsonb, p_descripcion text)
RETURNS bigint LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  cobro public.venta_cobros%ROWTYPE;
  venta public.ventas%ROWTYPE;
  id_guardado bigint;
  aplicado numeric;
  ingreso bigint;
BEGIN
  cobro := jsonb_populate_record(NULL::public.venta_cobros, p_cobro);
  SELECT * INTO venta FROM public.ventas
    WHERE id = cobro.venta_id AND clinica_id = cobro.clinica_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La venta no está disponible.'; END IF;

  IF cobro.solicitud_cobro IS NULL THEN RAISE EXCEPTION 'Falta el identificador de la solicitud.'; END IF;
  SELECT id INTO id_guardado FROM public.venta_cobros
    WHERE venta_id = venta.id AND clinica_id = venta.clinica_id AND solicitud_cobro = cobro.solicitud_cobro;
  IF FOUND THEN RETURN id_guardado; END IF;

  IF venta.estado = 'anulada' OR cobro.fecha IS NULL OR cobro.fecha < venta.fecha THEN
    RAISE EXCEPTION 'Revisa el estado y la fecha de la venta antes de registrar el cobro.';
  END IF;
  IF cobro.numero_recibo IS NOT NULL AND
    (length(cobro.numero_recibo) NOT BETWEEN 1 AND 40 OR cobro.numero_recibo ~ '[<>[:cntrl:]]') THEN
    RAISE EXCEPTION 'El número de recibo no es válido.';
  END IF;

  SELECT coalesce(sum(monto + retencion_ir_1 + retencion_ir_2), 0) INTO aplicado
    FROM public.venta_cobros WHERE venta_id = venta.id AND clinica_id = venta.clinica_id;
  IF aplicado + cobro.monto + cobro.retencion_ir_1 + cobro.retencion_ir_2 > venta.total THEN
    RAISE EXCEPTION 'El monto recibido y las retenciones superan el saldo actual de la venta.';
  END IF;

  IF cobro.monto > 0 THEN
    INSERT INTO public.finanzas (clinica_id, tipo, categoria, descripcion, monto, fecha, metodo_pago, referencia, creado_por)
      VALUES (venta.clinica_id, 'ingreso', 'ventas', p_descripcion, cobro.monto, cobro.fecha, cobro.metodo_pago,
        'VENTA-' || venta.id, cobro.creado_por)
      RETURNING id INTO ingreso;
  END IF;
  INSERT INTO public.venta_cobros (venta_id, clinica_id, fecha, monto, metodo_pago, referencia, creado_por,
                                  numero_recibo, retencion_ir_1, retencion_ir_2, finanzas_id, solicitud_cobro)
    VALUES (venta.id, venta.clinica_id, cobro.fecha, cobro.monto, cobro.metodo_pago, cobro.referencia, cobro.creado_por,
            cobro.numero_recibo, cobro.retencion_ir_1, cobro.retencion_ir_2, ingreso, cobro.solicitud_cobro)
    RETURNING id INTO id_guardado;
  RETURN id_guardado;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_cobro_cliente(jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_cobro_cliente(jsonb,text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT to_regprocedure('public.registrar_cobro_cliente(jsonb,text)') IS NOT NULL AS retenciones_cobros_listas;
