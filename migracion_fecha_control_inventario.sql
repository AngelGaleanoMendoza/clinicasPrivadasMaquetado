-- Cambiar la fecha de una carga de inventario (apertura o conteo de cierre de
-- una bodega) sin anularla ni volver a subirla: la carga, el movimiento de
-- existencia inicial que creó y sus lotes pasan a la nueva fecha.
-- Ejecutar completo en el SQL Editor de Supabase, después de
-- migracion_informe_maestro.sql. Se puede ejecutar más de una vez.
BEGIN;

-- Registro de los cambios de fecha de cada carga (de, a, motivo, quién y cuándo).
ALTER TABLE public.controles_inventario ADD COLUMN IF NOT EXISTS cambios_fecha jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.cambiar_fecha_control_inventario(p_clinica bigint,p_control uuid,p_fecha date,p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  c public.controles_inventario%ROWTYPE; rev public.reversiones_control_inventario%ROWTYPE;
  linea jsonb; fuente jsonb; producto bigint; movimiento bigint; lotes bigint[]; todos_lotes bigint[]:='{}';
  movimientos bigint[]:='{}'; productos bigint[]:='{}'; intactos bigint[]:='{}'; desde date; otro date;
  n_mov integer; n_lotes integer;
BEGIN
  PERFORM public._acceso_maestro(p_clinica,false);
  IF NOT public.is_superadmin() AND (SELECT p.rol FROM public.profiles p WHERE p.clinica_id=p_clinica AND
    (p.id=auth.uid() OR lower(p.email)=lower(nullif(auth.jwt()->>'email','')))
    ORDER BY (p.id=auth.uid()) DESC NULLS LAST LIMIT 1) IS DISTINCT FROM 'admin_empresa' THEN
    RAISE EXCEPTION 'Solo un administrador de la empresa puede cambiar la fecha de una carga.';
  END IF;
  IF p_fecha IS NULL THEN RAISE EXCEPTION 'Indica la nueva fecha de la carga.'; END IF;
  p_motivo:=public._excel_texto(p_motivo,'El motivo del cambio',300,true);
  PERFORM pg_advisory_xact_lock(hashtextextended('lumea-importar-excel:'||p_clinica,0));
  SELECT * INTO c FROM public.controles_inventario WHERE clinica_id=p_clinica AND id=p_control FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La carga seleccionada no pertenece a esta empresa.'; END IF;
  IF c.anulado_en IS NOT NULL OR NOT c.vigente THEN RAISE EXCEPTION 'Solo se puede cambiar la fecha de una carga vigente.'; END IF;
  IF p_fecha=c.fecha THEN RETURN jsonb_build_object('id',c.id,'fecha_anterior',c.fecha,'fecha',c.fecha,'movimientos',0,'lotes',0); END IF;
  IF p_fecha>current_date+40 THEN RAISE EXCEPTION 'La nueva fecha está demasiado adelante. Revisa el año.'; END IF;
  IF c.modo='cierre' AND extract(day FROM p_fecha+1)<>1 THEN RAISE EXCEPTION 'Usa el último día del mes para el conteo de cierre.'; END IF;
  IF c.modo='apertura' AND extract(day FROM p_fecha)<>1 AND extract(day FROM p_fecha+1)<>1 THEN
    RAISE EXCEPTION 'La apertura va con el primer día del mes o con el último día del mes anterior.';
  END IF;
  desde:=least(c.fecha,p_fecha);
  IF EXISTS (SELECT FROM public.cierres_maestro WHERE clinica_id=p_clinica AND mes+interval '1 month'>desde)
    OR EXISTS (SELECT FROM public.libro_diario a WHERE a.clinica_id=p_clinica AND a.fecha>=desde
      AND lower(a.documento)='maestro-'||to_char(a.fecha,'YYYY-MM')) THEN
    RAISE EXCEPTION 'Un cierre aprobado o un asiento de costo de ventas utiliza ese período.';
  END IF;
  IF EXISTS (SELECT FROM public.controles_inventario d WHERE d.clinica_id=p_clinica AND d.vigente AND d.id<>c.id
    AND lower(d.bodega)=lower(c.bodega) AND d.modo=c.modo AND d.fecha=p_fecha) THEN
    RAISE EXCEPTION 'La bodega % ya tiene una carga vigente con esa fecha.',c.bodega;
  END IF;
  -- Orden de la bodega: la apertura va antes de sus conteos y un conteo no salta otro.
  IF c.modo='apertura' THEN
    SELECT min(d.fecha) INTO otro FROM public.controles_inventario d WHERE d.clinica_id=p_clinica AND d.vigente AND d.id<>c.id
      AND lower(d.bodega)=lower(c.bodega) AND d.modo='cierre' AND d.fecha<=p_fecha;
    IF otro IS NOT NULL THEN
      RAISE EXCEPTION 'La bodega % tiene un conteo del %: la apertura debe quedar antes.',c.bodega,to_char(otro,'DD/MM/YYYY');
    END IF;
  ELSE
    SELECT max(d.fecha) INTO otro FROM public.controles_inventario d WHERE d.clinica_id=p_clinica AND d.vigente AND d.id<>c.id
      AND lower(d.bodega)=lower(c.bodega) AND d.modo='apertura' AND d.fecha>=p_fecha;
    IF otro IS NOT NULL THEN
      RAISE EXCEPTION 'La apertura de la bodega % es del %: el conteo debe quedar después.',c.bodega,to_char(otro,'DD/MM/YYYY');
    END IF;
    IF EXISTS (SELECT FROM public.controles_inventario d WHERE d.clinica_id=p_clinica AND d.vigente AND d.id<>c.id
      AND lower(d.bodega)=lower(c.bodega) AND d.modo='cierre' AND d.fecha BETWEEN least(c.fecha,p_fecha) AND greatest(c.fecha,p_fecha)) THEN
      RAISE EXCEPTION 'La bodega % tiene otro conteo entre ambas fechas.',c.bodega;
    END IF;
  END IF;
  SELECT * INTO rev FROM public.reversiones_control_inventario WHERE control_id=c.id;
  FOR linea IN SELECT x FROM jsonb_array_elements(c.filas) x ORDER BY (x->>'inventario_id')::bigint LOOP
    IF linea->>'accion' IN ('documental','alta_catalogo') OR linea->>'inventario_id' IS NULL THEN CONTINUE; END IF;
    producto:=(linea->>'inventario_id')::bigint; movimiento:=(linea->>'movimiento_inicial_id')::bigint;
    PERFORM id FROM public.inventario WHERE clinica_id=p_clinica AND id=producto FOR UPDATE;
    lotes:='{}';
    FOR fuente IN SELECT value FROM jsonb_array_elements(coalesce(linea->'origenes',jsonb_build_array(linea))) LOOP
      IF fuente->>'lote_fisico_id' IS NOT NULL THEN lotes:=array_append(lotes,(fuente->>'lote_fisico_id')::bigint); END IF;
    END LOOP;
    -- La existencia que creó la carga no puede quedar después de salidas del mismo producto.
    IF p_fecha>c.fecha AND movimiento IS NOT NULL AND EXISTS (SELECT FROM public.inventario_movimientos m
      WHERE m.clinica_id=p_clinica AND m.inventario_id=producto AND m.id<>movimiento AND m.tipo='salida'
        AND m.fecha>=c.fecha AND m.fecha<p_fecha) THEN
      RAISE EXCEPTION 'Hay salidas de % antes del %: la carga no puede quedar después de ellas.',linea->>'nombre',to_char(p_fecha,'DD/MM/YYYY');
    END IF;
    IF p_fecha>c.fecha AND cardinality(lotes)>0 AND to_regclass('public.venta_items') IS NOT NULL AND EXISTS (
      SELECT FROM public.venta_items vi JOIN public.ventas v ON v.id=vi.venta_id
      WHERE v.clinica_id=p_clinica AND v.estado IS DISTINCT FROM 'anulada' AND v.fecha<p_fecha
        AND (to_jsonb(vi)->>'lote_id')::bigint=ANY(lotes)) THEN
      RAISE EXCEPTION 'Un lote de % se vendió antes del %.',linea->>'nombre',to_char(p_fecha,'DD/MM/YYYY');
    END IF;
    -- Si la ficha no cambió desde la carga, se podrá seguir anulando después del cambio de fecha.
    IF rev.control_id IS NOT NULL AND rev.productos->(producto::text)->>'huella'=public._huella_control_inventario(p_clinica,producto) THEN
      intactos:=array_append(intactos,producto);
    END IF;
    IF movimiento IS NOT NULL THEN movimientos:=array_append(movimientos,movimiento); END IF;
    todos_lotes:=todos_lotes||lotes;
    productos:=array_append(productos,producto);
  END LOOP;
  UPDATE public.inventario_movimientos SET fecha=p_fecha WHERE clinica_id=p_clinica AND id=ANY(movimientos)
    AND fecha=c.fecha AND motivo LIKE 'Excel · Apertura de inventario · %';
  GET DIAGNOSTICS n_mov=ROW_COUNT;
  UPDATE public.inventario_lotes SET fecha_ingreso=p_fecha WHERE clinica_id=p_clinica AND id=ANY(todos_lotes) AND fecha_ingreso=c.fecha;
  GET DIAGNOSTICS n_lotes=ROW_COUNT;
  UPDATE public.controles_inventario SET fecha=p_fecha,
    cambios_fecha=coalesce(cambios_fecha,'[]'::jsonb)||jsonb_build_array(jsonb_build_object('de',c.fecha,'a',p_fecha,'motivo',p_motivo,
      'por',auth.uid(),'en',clock_timestamp()))
    WHERE id=c.id;
  IF rev.control_id IS NOT NULL AND cardinality(intactos)>0 THEN
    FOREACH producto IN ARRAY intactos LOOP
      rev.productos:=jsonb_set(rev.productos,ARRAY[producto::text,'huella'],to_jsonb(public._huella_control_inventario(p_clinica,producto)));
    END LOOP;
    UPDATE public.reversiones_control_inventario SET productos=rev.productos WHERE control_id=c.id;
  END IF;
  RETURN jsonb_build_object('id',c.id,'fecha_anterior',c.fecha,'fecha',p_fecha,'movimientos',n_mov,'lotes',n_lotes,
    'productos',cardinality(productos));
END $$;
REVOKE ALL ON FUNCTION public.cambiar_fecha_control_inventario(bigint,uuid,date,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.cambiar_fecha_control_inventario(bigint,uuid,date,text) TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;

SELECT to_regprocedure('public.cambiar_fecha_control_inventario(bigint,uuid,date,text)') IS NOT NULL AS cambio_de_fecha_listo;
