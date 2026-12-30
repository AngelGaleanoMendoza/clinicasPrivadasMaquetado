-- Después de migracion_informe_maestro.sql. Ejecutar el archivo completo.
-- La revisión es parcial: no sustituye la apertura, la factura ni un cierre mensual.
BEGIN;
ALTER TABLE public.inventario_lotes ADD COLUMN IF NOT EXISTS costo_conciliado numeric(14,4)
  CHECK (costo_conciliado>0);
-- Una columna nueva vacía no debe invalidar la huella de una carga anterior.
-- Un cambio real de costo sí debe impedir que se deshaga sin revisión.
CREATE OR REPLACE FUNCTION public._huella_control_inventario(p_clinica bigint,p_producto bigint)
RETURNS text LANGUAGE sql STABLE SET search_path='' SET timezone='UTC' AS $$
  SELECT md5(jsonb_build_array(to_jsonb(i)-ARRAY['updated_at','actualizado_en'],
    (SELECT jsonb_agg(to_jsonb(m)-ARRAY['updated_at','actualizado_en'] ORDER BY m.id) FROM public.inventario_movimientos m
     WHERE m.clinica_id=p_clinica AND m.inventario_id=i.id),
    (SELECT jsonb_agg(to_jsonb(l)-CASE WHEN l.costo_conciliado IS NULL
         THEN ARRAY['updated_at','actualizado_en','costo_conciliado'] ELSE ARRAY['updated_at','actualizado_en'] END ORDER BY l.id)
     FROM public.inventario_lotes l WHERE l.clinica_id=p_clinica AND l.inventario_id=i.id))::text)
  FROM public.inventario i WHERE i.clinica_id=p_clinica AND i.id=p_producto;
$$;
REVOKE ALL ON FUNCTION public._huella_control_inventario(bigint,bigint) FROM PUBLIC,anon,authenticated;

CREATE TABLE IF NOT EXISTS public.conciliaciones_fisicas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinica_id bigint NOT NULL REFERENCES public.clinicas(id) ON DELETE CASCADE,
  fecha date NOT NULL, revision text NOT NULL, solicitud text NOT NULL, filas jsonb NOT NULL,
  creado_por uuid NOT NULL, creado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE(clinica_id, revision)
);
ALTER TABLE public.conciliaciones_fisicas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conciliaciones_fisicas FROM PUBLIC,anon,authenticated;
DROP POLICY IF EXISTS conciliaciones_lectura ON public.conciliaciones_fisicas;
CREATE POLICY conciliaciones_lectura ON public.conciliaciones_fisicas FOR SELECT TO authenticated
  USING ('inventario'=ANY(public.modulos_importacion_excel(clinica_id)));
GRANT SELECT ON public.conciliaciones_fisicas TO authenticated;

-- La valoración del saldo disponible es independiente del costo original de compra.
CREATE OR REPLACE FUNCTION public._valoracion_fisica(p_clinica bigint,p_producto bigint DEFAULT NULL)
RETURNS TABLE (producto bigint, nombre text, unidad text, stock numeric, base numeric,
               unidades_lotes numeric, valor_lotes numeric, valor numeric)
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT i.id::bigint, i.nombre::text, i.unidad::text, i.stock_actual::numeric, i.costo_unitario::numeric,
    l.unidades,l.importe, CASE WHEN i.stock_actual>=l.unidades THEN
      l.importe+CASE WHEN i.stock_actual=l.unidades THEN 0 ELSE (i.stock_actual-l.unidades)*i.costo_unitario END END
  FROM public.inventario i CROSS JOIN LATERAL (
    SELECT coalesce(sum(x.cantidad_disponible),0) unidades,
      coalesce(sum(x.cantidad_disponible*coalesce(x.costo_conciliado,x.costo_unitario)),0) importe
    FROM public.inventario_lotes x WHERE x.clinica_id=p_clinica AND x.inventario_id=i.id AND x.cantidad_disponible>0
  ) l WHERE i.clinica_id=p_clinica AND (p_producto IS NULL OR i.id=p_producto)
$$;
REVOKE ALL ON FUNCTION public._valoracion_fisica(bigint,bigint) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public._plan_conteo_fisico(p_clinica bigint,p_fecha date,d jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  p public.inventario%ROWTYPE; l public.inventario_lotes%ROWTYPE; ids bigint[];
  objetivo numeric:=(d->>'conteo')::numeric; excel numeric:=(d->>'existencia')::numeric;
  base numeric; corte date; es_inicio boolean; anclado boolean;
  neto numeric; posterior numeric; minimo numeric; stock numeric; kardex numeric; delta numeric;
  lotes numeric; lotes_corte numeric; libre numeric; resto numeric; tomar numeric;
  partes jsonb:='[]'; importe numeric; costo numeric; estado text; problema text;
  fila jsonb; falta boolean:=false; pendiente boolean:=objetivo IS NULL;
  integral boolean:=d ? 'costo_excel'; referencia boolean:=false;
  costo_excel numeric; valor_excel numeric; valor_previo numeric; importe_lotes numeric;
  ajustar boolean:=false; rectifica boolean:=false; previa jsonb; posteriores boolean;
  importe_restante numeric; uds_restantes numeric; proyeccion numeric;
BEGIN
  IF jsonb_typeof(d->'fila') IS DISTINCT FROM 'number' OR (d->>'fila')::int NOT BETWEEN 1 AND 1048576
    OR nullif(btrim(d->>'nombre'),'') IS NULL OR nullif(btrim(d->>'unidad'),'') IS NULL
    OR length(d->>'nombre')>500 OR length(d->>'unidad')>60 OR length(d->>'nota')>1000
    OR jsonb_typeof(d->'existencia') IS DISTINCT FROM 'number' OR excel NOT BETWEEN 0 AND 999999999.999
    OR excel<>round(excel,3) OR NOT (d ? 'conteo') OR jsonb_typeof(d->'conteo') NOT IN ('number','null')
    OR objetivo NOT BETWEEN 0 AND 999999999.999 OR objetivo<>round(objetivo,3) THEN
    RAISE EXCEPTION 'Revisa la identificación o las cantidades de la fila %.',d->>'fila';
  END IF;
  fila:=jsonb_build_object('fila',(d->>'fila')::int,'nombre',d->>'nombre','unidad',d->>'unidad',
    'existencia',excel,'conteo',objetivo,'nota',d->>'nota','par',(d->>'par')::int,'estado','bloqueado');
  IF integral THEN
    IF jsonb_typeof(d->'costo_excel') NOT IN ('number','null') OR jsonb_typeof(d->'valor_excel') IS DISTINCT FROM 'number'
       OR jsonb_typeof(d->'solo_referencia') IS DISTINCT FROM 'boolean' OR jsonb_typeof(d->'marcada') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Revisa la valoración de la fila %.',d->>'fila';
    END IF;
    costo_excel:=(d->>'costo_excel')::numeric;
    valor_excel:=(d->>'valor_excel')::numeric;
    referencia:=(d->>'solo_referencia')::boolean;
    IF referencia<>pendiente OR (referencia AND (excel<>0 OR d->>'par' IS NOT NULL))
       OR (objetivo>0 AND coalesce(costo_excel,0)<=0)
       OR costo_excel<0 OR costo_excel>=1e9 OR costo_excel<>round(costo_excel,4)
       OR valor_excel<>coalesce(objetivo*costo_excel,0) THEN
      RAISE EXCEPTION 'El costo y el valor no corresponden al conteo de la fila %.',d->>'fila';
    END IF;
    fila:=fila||jsonb_build_object('costo_excel',costo_excel,'valor_excel',valor_excel,'marcada',d->'marcada',
      'solo_referencia',referencia,'ajustar_costo',false,'rectifica',false);
  END IF;
  -- El formato de valoración puede anteponer «SKU · » al nombre.
  SELECT array_agg(i.id ORDER BY i.id) INTO ids FROM public.inventario i
    WHERE i.clinica_id=p_clinica AND lower(btrim(coalesce(i.unidad,'unidad')))=lower(btrim(d->>'unidad'))
    AND lower(btrim(regexp_replace(d->>'nombre','[[:space:]]+',' ','g'))) IN (
      lower(btrim(regexp_replace(i.nombre,'[[:space:]]+',' ','g'))),
      lower(btrim(regexp_replace(i.sku||' · '||i.nombre,'[[:space:]]+',' ','g'))));
  IF cardinality(ids) IS DISTINCT FROM 1 THEN
    RETURN fila||jsonb_build_object('aviso',CASE WHEN ids IS NULL THEN 'Sin coincidencia de nombre y unidad.'
      ELSE 'Hay varias fichas con el mismo nombre y unidad. Revisa el código.' END);
  END IF;
  SELECT * INTO STRICT p FROM public.inventario WHERE id=ids[1] AND clinica_id=p_clinica FOR UPDATE;
  PERFORM 1 FROM public.inventario_movimientos WHERE clinica_id=p_clinica AND inventario_id=p.id ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.inventario_lotes WHERE clinica_id=p_clinica AND inventario_id=p.id ORDER BY id FOR UPDATE;
  fila:=fila||jsonb_build_object('producto',p.id,'huella',public._huella_control_inventario(p_clinica,p.id));

  -- Último saldo documentado. Los conteos parciales no se convierten en cierres.
  WITH saldos AS (
    SELECT c.fecha, false aprobado, extract(day FROM c.fecha)=1 inicio,
      (x->>'actual')::numeric q
    FROM public.controles_inventario c CROSS JOIN LATERAL jsonb_array_elements(c.filas) x
    WHERE c.clinica_id=p_clinica AND c.vigente AND c.modo='apertura' AND c.fecha<=p_fecha
      AND (x->>'inventario_id')::bigint=p.id
    UNION ALL
    SELECT (c.mes+interval '1 month')::date-1,true,false,(x->>'actual')::numeric
    FROM public.cierres_maestro c CROSS JOIN LATERAL jsonb_array_elements(c.fuentes->'conteos') x
    WHERE c.clinica_id=p_clinica AND c.mes+interval '1 month'<=p_fecha
      AND (x->>'inventario_id')::bigint=p.id
  ) SELECT fecha,inicio,sum(q) INTO corte,es_inicio,base FROM saldos
    GROUP BY fecha,aprobado,inicio ORDER BY fecha DESC, aprobado DESC LIMIT 1;

  -- Los movimientos ya incluyen las ventas y sus anulaciones. No sumar las facturas otra vez.
  WITH mov AS (
    SELECT m.fecha,m.id,CASE WHEN m.tipo='entrada' THEN m.cantidad ELSE -m.cantidad END q,
      (m.tipo='entrada' AND (coalesce(m.motivo,'') IN ('Existencia inicial','Excel · Existencia inicial')
        OR m.motivo LIKE 'Excel · Apertura de inventario · %')) inicial
    FROM public.inventario_movimientos m WHERE m.clinica_id=p_clinica AND m.inventario_id=p.id
  ), flujo AS (
    SELECT *,sum(q) FILTER(WHERE fecha>p_fecha) OVER (ORDER BY fecha,id) corrida FROM mov
  )
  SELECT coalesce(sum(q) FILTER(WHERE fecha<=p_fecha AND (corte IS NULL OR fecha>corte OR
      (fecha=corte AND es_inicio AND inicial IS NOT TRUE))),0),
    coalesce(sum(q) FILTER(WHERE fecha>p_fecha),0),least(0,min(corrida)),
    base IS NOT NULL OR coalesce(bool_or(inicial AND fecha<=p_fecha),false)
  INTO neto,posterior,minimo,anclado FROM flujo;
  stock:=p.stock_actual-posterior;
  kardex:=coalesce(base,0)+neto;
  fila:=fila||jsonb_build_object('stock',stock,'kardex',kardex,'actual',p.stock_actual,'posterior',posterior);
  IF integral THEN
    SELECT v.valor,v.valor_lotes INTO valor_previo,importe_lotes FROM public._valoracion_fisica(p_clinica,p.id) v;
    SELECT EXISTS(SELECT FROM public.inventario_movimientos m WHERE m.clinica_id=p_clinica AND m.inventario_id=p.id AND m.fecha>p_fecha)
        OR EXISTS(SELECT FROM public.inventario_lotes l2 WHERE l2.clinica_id=p_clinica AND l2.inventario_id=p.id AND l2.fecha_ingreso>p_fecha)
      INTO posteriores;
    fila:=fila||jsonb_build_object('valor_anterior',valor_previo,'costo_anterior',p.costo_unitario,'hay_posteriores',posteriores);
    IF referencia THEN
      IF stock=0 AND kardex=0 THEN RETURN fila||jsonb_build_object('estado','referencia'); END IF;
      RETURN fila||jsonb_build_object('aviso','Falta el conteo físico. Verifica el saldo antes de aplicar un ajuste.');
    END IF;
    SELECT x||jsonb_build_object('comprobante',a.id) INTO previa
      FROM public.conciliaciones_fisicas a CROSS JOIN LATERAL jsonb_array_elements(a.filas) x
      WHERE a.clinica_id=p_clinica AND a.fecha=p_fecha AND (x->>'producto')::bigint=p.id
      ORDER BY a.creado_en DESC,a.id LIMIT 1;
    rectifica:=previa IS NOT NULL AND (previa->>'objetivo')::numeric IS DISTINCT FROM objetivo;
    IF previa IS NOT NULL THEN
      fila:=fila||jsonb_build_object('rectifica',rectifica,'comprobante_anterior',previa->'comprobante');
    END IF;
  END IF;
  IF EXISTS (SELECT FROM public.controles_inventario c CROSS JOIN LATERAL jsonb_array_elements(c.filas) x
      WHERE c.clinica_id=p_clinica AND c.vigente AND (x->>'inventario_id')::bigint=p.id AND
        (c.fecha>p_fecha OR (c.fecha=p_fecha AND (c.modo='cierre' OR extract(day FROM c.fecha)<>1)))) THEN
    problema:='Hay un control de bodega en este corte o posterior. Revisa el control vigente.';
  ELSIF EXISTS (SELECT FROM public.conciliaciones_fisicas a CROSS JOIN LATERAL jsonb_array_elements(a.filas) x
      WHERE a.clinica_id=p_clinica AND (a.fecha>p_fecha OR (a.fecha=p_fecha AND NOT integral)) AND (x->>'producto')::bigint=p.id) THEN
    problema:='Ya hay una conciliación para este producto en esa fecha o después.';
  ELSIF previa IS NOT NULL AND (stock IS DISTINCT FROM (previa->>'objetivo')::numeric OR stock IS DISTINCT FROM kardex
      OR (rectifica AND (posteriores OR previa->>'par' IS NOT NULL))) THEN
    problema:='El saldo ya conciliado cambió o corresponde a un traslado. Revisa el comprobante anterior.';
  ELSIF NOT anclado AND kardex IS DISTINCT FROM stock THEN
    problema:='El historial difiere de la ficha y falta un saldo de apertura comprobable.';
  ELSIF kardex<0 OR stock IS NULL OR EXISTS (SELECT FROM public.inventario_movimientos m
      WHERE m.clinica_id=p_clinica AND m.inventario_id=p.id AND
        (m.fecha IS NULL OR m.tipo IS NULL OR m.tipo NOT IN ('entrada','salida') OR m.cantidad IS NULL OR m.cantidad<=0)) THEN
    problema:='Hay movimientos incompletos o un saldo negativo. Revisa el kárdex.';
  ELSIF pendiente AND (d->'pendiente' IS DISTINCT FROM 'true'::jsonb OR excel<>stock OR stock<>kardex
      OR p.costo_unitario IS NOT NULL OR d->>'par' IS NOT NULL) THEN
    problema:='Falta el conteo físico o cambió la existencia o el costo. Revisa el producto.';
  ELSIF stock=objetivo AND kardex<>objetivo THEN
    problema:='La ficha ya coincide con el físico, pero el kárdex difiere. Verifica la apertura y los movimientos.';
  -- Si una venta quedó incompleta, un ajuste físico escondería el error de su factura.
  -- Comprobar las salidas originales por fecha y número (pueden repetirse).
  -- Una anulación conserva la salida y se devuelve en la fecha de la anulación.
  ELSIF EXISTS (
    WITH facturas AS (
      SELECT v.fecha,lower(v.numero) doc,sum(i.cantidad) unidades,
        coalesce(sum(i.cantidad) FILTER(WHERE v.estado='anulada'),0) anuladas
      FROM public.ventas v JOIN public.venta_items i ON i.venta_id=v.id AND i.clinica_id=v.clinica_id
      WHERE v.clinica_id=p_clinica AND i.inventario_id=p.id AND NOT v.saldo_inicial
        AND (corte IS NULL OR v.fecha>corte OR (es_inicio AND v.fecha=corte))
      GROUP BY v.fecha,lower(v.numero)
    ), movimientos AS (
      SELECT m.fecha,m.tipo,lower(m.motivo) motivo,m.cantidad
      FROM public.inventario_movimientos m WHERE m.clinica_id=p_clinica AND m.inventario_id=p.id
    )
    SELECT FROM facturas f WHERE f.unidades IS DISTINCT FROM (
      SELECT sum(CASE WHEN m.tipo='salida' THEN m.cantidad ELSE -m.cantidad END) FROM movimientos m
      WHERE m.fecha=f.fecha AND ((m.tipo='salida' AND split_part(m.motivo,' · ',1)='venta '||f.doc)
        OR (m.tipo='entrada' AND m.motivo='corrección de venta '||f.doc)))
    UNION ALL
    SELECT FROM facturas f GROUP BY f.doc HAVING sum(f.anuladas)<>coalesce((
      SELECT sum(m.cantidad) FROM movimientos m WHERE m.tipo='entrada' AND m.motivo='anulación de venta '||f.doc
        AND (corte IS NULL OR m.fecha>corte OR (es_inicio AND m.fecha=corte))),0)
  ) THEN
    problema:='Las ventas y sus salidas o anulaciones no coinciden. Revisa las facturas antes de ajustar.';
  END IF;
  IF problema IS NOT NULL THEN RETURN fila||jsonb_build_object('aviso',problema); END IF;
  -- Una baja solo se puede confirmar eligiendo expresamente muestra u obsoleto.
  IF pendiente THEN objetivo:=0; END IF;
  delta:=objetivo-kardex;
  SELECT coalesce(sum(cantidad_disponible),0),coalesce(sum(cantidad_disponible) FILTER (WHERE fecha_ingreso<=p_fecha),0)
    INTO lotes,lotes_corte FROM public.inventario_lotes WHERE clinica_id=p_clinica AND inventario_id=p.id;
  IF objetivo+minimo<0 THEN
    problema:='La corrección dejaría sin existencias una salida posterior al conteo.';
  ELSIF lotes>kardex+posterior OR lotes_corte>kardex OR (pendiente AND lotes_corte>0) THEN
    problema:='Hay lotes incompatibles con el saldo reconstruido. Revisa su disponibilidad y costo.';
  END IF;
  IF problema IS NOT NULL THEN RETURN fila||jsonb_build_object('aviso',problema); END IF;

  -- Igual que la venta automática: primero saldo libre, después FIFO. Reservar salidas posteriores.
  costo:=CASE WHEN integral AND delta>0 THEN costo_excel ELSE p.costo_unitario END;
  importe:=round(abs(delta)*costo,2);
  IF delta<0 THEN
    libre:=greatest(0,least(kardex+posterior-lotes,kardex+minimo-lotes_corte));
    tomar:=least(libre,-delta);
    resto:=-delta-tomar;
    importe:=0;
    IF tomar>0 THEN
      partes:=jsonb_build_array(jsonb_build_object('cantidad',tomar,'costo',costo));
      importe:=round(tomar*costo,2);
      falta:=costo IS NULL;
    END IF;
    FOR l IN SELECT * FROM public.inventario_lotes WHERE clinica_id=p_clinica AND inventario_id=p.id
        AND fecha_ingreso<=p_fecha AND cantidad_disponible>0 ORDER BY fecha_ingreso,id LOOP
      EXIT WHEN resto=0;
      tomar:=least(l.cantidad_disponible,resto);
      partes:=partes||jsonb_build_array(jsonb_build_object('lote',l.id,'cantidad',tomar,'costo',coalesce(l.costo_conciliado,l.costo_unitario)));
      importe:=importe+round(tomar*coalesce(l.costo_conciliado,l.costo_unitario),2);
      resto:=resto-tomar;
    END LOOP;
    IF resto>0 THEN RETURN fila||jsonb_build_object('aviso','No quedan unidades de ese corte disponibles para ajustar.'); END IF;
    SELECT round(sum((x->>'cantidad')::numeric*(x->>'costo')::numeric)/(-delta),4) INTO costo FROM jsonb_array_elements(partes) x;
    IF falta THEN costo:=NULL; END IF;
  END IF;
  estado:=CASE WHEN delta=0 AND stock=objetivo THEN 'igual' WHEN pendiente THEN 'pendiente'
    WHEN delta=0 THEN 'reparar' WHEN d->>'par' IS NOT NULL THEN 'traslado' ELSE 'ajuste' END;
  IF integral AND objetivo>0 THEN
    -- Comparar lo que quedaría tras consumir por FIFO, sin redondear el costo a centavos.
    SELECT lotes-coalesce(sum((x->>'cantidad')::numeric),0),
           importe_lotes-coalesce(sum((x->>'cantidad')::numeric*(x->>'costo')::numeric),0)
      INTO uds_restantes,importe_restante FROM jsonb_array_elements(partes) x WHERE x ? 'lote';
    proyeccion:=importe_restante+greatest(delta,0)*costo_excel+
      CASE WHEN objetivo=uds_restantes+greatest(delta,0) THEN 0
           ELSE (objetivo-uds_restantes-greatest(delta,0))*p.costo_unitario END;
    ajustar:=costo_excel IS DISTINCT FROM p.costo_unitario OR proyeccion IS DISTINCT FROM valor_excel;
    IF ajustar AND posteriores THEN
      RETURN fila||jsonb_build_object('aviso','Hay operaciones posteriores. No se puede revalorar el saldo de ese corte.');
    END IF;
    IF ajustar THEN
      IF estado='igual' THEN estado:='costo'; END IF;
      fila:=fila||jsonb_build_object('ajustar_costo',true,'valor_proyectado',proyeccion,
        'lotes_anteriores',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',z.id,'disponible',z.cantidad_disponible,
          'original',z.costo_unitario,'conciliado',z.costo_conciliado) ORDER BY z.id),'[]'::jsonb)
          FROM public.inventario_lotes z WHERE z.clinica_id=p_clinica AND z.inventario_id=p.id AND z.cantidad_disponible>0));
    END IF;
  END IF;
  RETURN fila||jsonb_build_object('estado',estado,'objetivo',objetivo,'delta',delta,'nuevo',objetivo+posterior,
    'costo',costo,'importe',importe,'partes',partes,'lotes',lotes);
END $$;
REVOKE ALL ON FUNCTION public._plan_conteo_fisico(bigint,date,jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.conciliar_inventario_fisico(p_clinica bigint,p_fecha date,p_filas jsonb,
  p_confirmar boolean DEFAULT false,p_revision text DEFAULT NULL,p_seleccion jsonb DEFAULT '[]')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE
  plan jsonb:='[]'; vista jsonb:='[]'; aplicadas jsonb:='[]'; d jsonb; r jsonb; par jsonb; parte jsonb;
  v_revision text; firma text; aviso text; motivo text; detalle text; producto bigint;
  id_carga uuid:=gen_random_uuid(); previa public.conciliaciones_fisicas%ROWTYPE;
  delta numeric; costo numeric; guardado numeric; movimiento bigint; nuevo_lote bigint; lotes jsonb; promedio numeric;
  integral boolean; resumen jsonb:='{}'; consentimiento jsonb; costo_meta numeric; valor_guardado numeric;
  origen jsonb; destino jsonb; valor_traslado numeric;
BEGIN
  PERFORM public._acceso_maestro(p_clinica,false);
  IF auth.uid() IS NULL OR (NOT coalesce(public.is_superadmin(),false) AND NOT EXISTS
      (SELECT FROM public.profiles WHERE id=auth.uid() AND clinica_id=p_clinica AND rol='admin_empresa')) THEN
    RAISE EXCEPTION 'Solo un administrador de la empresa puede conciliar el inventario.';
  END IF;
  IF p_clinica IS NULL OR p_fecha IS NULL OR NOT isfinite(p_fecha) OR p_confirmar IS NULL OR
    jsonb_typeof(p_filas) IS DISTINCT FROM 'array' OR jsonb_array_length(p_filas) NOT BETWEEN 1 AND 500 OR
    jsonb_typeof(p_seleccion) IS DISTINCT FROM 'array' OR jsonb_array_length(p_seleccion)>500 OR
    octet_length(p_filas::text)>1500000 THEN RAISE EXCEPTION 'Revisa la fecha y selecciona de 1 a 500 filas.'; END IF;
  IF EXISTS (SELECT FROM jsonb_array_elements(p_filas) x GROUP BY (x->>'fila')::int HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Hay filas repetidas en el conteo.';
  END IF;
  integral:=(p_filas->0) ? 'costo_excel';
  IF EXISTS (SELECT FROM jsonb_array_elements(p_filas) x WHERE (x ? 'costo_excel')<>integral) THEN
    RAISE EXCEPTION 'No se pueden combinar modalidades de conteo.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('lumea-importar-excel:'||p_clinica,0));
  firma:=md5(jsonb_build_array(p_fecha,p_filas,p_seleccion)::text);
  IF p_confirmar THEN
    SELECT * INTO previa FROM public.conciliaciones_fisicas WHERE clinica_id=p_clinica AND revision=p_revision;
    IF FOUND THEN
      IF previa.solicitud<>firma THEN RAISE EXCEPTION 'La revisión ya se confirmó con otra selección. Vuelve a revisar.'; END IF;
      RETURN jsonb_build_object('id',previa.id,'filas',previa.filas,'revision',previa.revision,'repetida',true);
    END IF;
  END IF;
  IF p_fecha>(current_timestamp AT TIME ZONE 'America/Managua')::date THEN
    aviso:='El conteo tiene fecha futura. Confirma la fecha real de la toma física antes de guardar.';
  ELSIF EXISTS (SELECT FROM public.cierres_maestro WHERE clinica_id=p_clinica AND mes+interval '1 month'>p_fecha)
     OR EXISTS (SELECT FROM public.libro_diario WHERE clinica_id=p_clinica AND fecha>=p_fecha
       AND lower(documento)='maestro-'||to_char(fecha,'YYYY-MM')) THEN
    aviso:='Un cierre aprobado o un asiento de costo de ventas protege este período.';
  END IF;
  IF p_confirmar AND aviso IS NOT NULL THEN RAISE EXCEPTION '%',aviso; END IF;
  FOR d IN SELECT value FROM jsonb_array_elements(p_filas) ORDER BY (value->>'fila')::int LOOP
    plan:=plan||jsonb_build_array(public._plan_conteo_fisico(p_clinica,p_fecha,d));
  END LOOP;
  IF EXISTS (SELECT FROM jsonb_array_elements(plan) x WHERE x->>'producto' IS NOT NULL
      GROUP BY x->>'producto' HAVING count(*)>1) THEN RAISE EXCEPTION 'Dos filas apuntan al mismo producto.'; END IF;

  -- El traslado necesita ambas fichas y el mismo número de unidades en sentidos opuestos.
  FOR r IN SELECT value FROM jsonb_array_elements(plan) LOOP
    IF r->>'par' IS NOT NULL THEN
      SELECT x INTO par FROM jsonb_array_elements(plan) x WHERE x->'fila'=r->'par';
      IF integral AND r->>'estado'='traslado' AND par->>'estado'='traslado' THEN
        origen:=CASE WHEN (r->>'delta')::numeric<0 THEN r ELSE par END;
        destino:=CASE WHEN (r->>'delta')::numeric>0 THEN r ELSE par END;
        SELECT sum((x->>'cantidad')::numeric*(x->>'costo')::numeric) INTO valor_traslado
          FROM jsonb_array_elements(origen->'partes') x;
        IF valor_traslado IS DISTINCT FROM (destino->>'delta')::numeric*(destino->>'costo_excel')::numeric THEN
          r:=r||jsonb_build_object('estado','bloqueado','aviso','El costo de origen difiere del destino en el Excel. Revisa ambos lados del traslado.');
          vista:=vista||jsonb_build_array(r);
          CONTINUE;
        END IF;
      END IF;
      IF par IS NULL OR par->'par' IS DISTINCT FROM r->'fila' OR r->'par'=r->'fila' OR par->'unidad'<>r->'unidad'
         OR r->>'estado' NOT IN ('traslado','igual') OR par->>'estado'<>r->>'estado'
         OR (r->>'delta')::numeric+(par->>'delta')::numeric<>0
         OR (r->>'delta')::numeric<0 AND r->>'importe' IS NULL OR (par->>'delta')::numeric<0 AND par->>'importe' IS NULL
         OR (r->>'estado'='traslado' AND ((r->>'existencia')::numeric<>(r->>'kardex')::numeric
           OR (par->>'existencia')::numeric<>(par->>'kardex')::numeric)) THEN
        r:=r||jsonb_build_object('estado','bloqueado','aviso','Verifica ambas filas del traslado, sus costos y cantidades.');
      ELSIF (r->>'delta')::numeric>0 THEN
        r:=r||jsonb_build_object('costo',par->'costo','importe',par->'importe','partes',par->'partes');
      END IF;
    END IF;
    vista:=vista||jsonb_build_array(r);
  END LOOP;
  IF integral THEN
    WITH incluidos AS (SELECT (x->>'producto')::bigint id FROM jsonb_array_elements(vista) x)
    SELECT jsonb_build_object('valoracion',true,
      'valor_excel',(SELECT round(sum((x->>'valor_excel')::numeric),2) FROM jsonb_array_elements(vista) x),
      'valor_sistema',CASE WHEN count(*) FILTER(WHERE v.valor IS NULL)=0 THEN round(coalesce(sum(v.valor),0),2) END,
      'sin_costo',count(*) FILTER(WHERE v.valor IS NULL),
      'posteriores',EXISTS(SELECT FROM public.inventario_movimientos m WHERE m.clinica_id=p_clinica AND m.fecha>p_fecha)
        OR EXISTS(SELECT FROM public.inventario_lotes l WHERE l.clinica_id=p_clinica AND l.fecha_ingreso>p_fecha),
      'fuera_excel',coalesce(jsonb_agg(jsonb_build_object('nombre',v.nombre,'unidad',v.unidad,'stock',v.stock)
        ORDER BY v.producto) FILTER(WHERE v.stock IS DISTINCT FROM 0 AND i.id IS NULL),'[]'::jsonb))
      INTO resumen FROM public._valoracion_fisica(p_clinica) v LEFT JOIN incluidos i ON i.id=v.producto;
  END IF;
  v_revision:=md5(jsonb_build_array(p_clinica,p_fecha,p_filas,vista,resumen)::text);
  IF NOT p_confirmar THEN
    RETURN resumen||jsonb_build_object('revision',v_revision,'filas',vista,'aviso',aviso);
  END IF;
  IF p_revision IS DISTINCT FROM v_revision THEN
    RAISE EXCEPTION 'Las existencias, los lotes o los movimientos cambiaron. Vuelve a revisar el conteo.';
  END IF;
  IF jsonb_array_length(p_seleccion)=0 OR EXISTS (SELECT FROM jsonb_array_elements(p_seleccion) s
    WHERE jsonb_typeof(s->'fila') IS DISTINCT FROM 'number' OR s->>'motivo' IS NULL OR NOT EXISTS
      (SELECT FROM jsonb_array_elements(vista) x WHERE x->'fila'=s->'fila'))
    OR EXISTS (SELECT FROM jsonb_array_elements(p_seleccion) s GROUP BY s->'fila' HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Selecciona filas válidas sin repetir.';
  END IF;
  FOR r,motivo,consentimiento IN SELECT x,s->>'motivo',s FROM jsonb_array_elements(vista) x JOIN jsonb_array_elements(p_seleccion) s
      ON s->'fila'=x->'fila' ORDER BY (x->>'delta')::numeric LOOP
    IF NOT ((r->>'estado' IN ('ajuste','reparar','costo') AND motivo='conteo')
      OR (r->>'estado'='pendiente' AND motivo IN ('muestra','obsoleto'))
      OR (r->>'estado'='traslado' AND motivo='traslado' AND EXISTS (
        SELECT FROM jsonb_array_elements(p_seleccion) s WHERE s->'fila'=r->'par' AND s->>'motivo'='traslado'))) THEN
      RAISE EXCEPTION 'Revisa el motivo de la fila % y selecciona ambos lados de cada traslado.',r->>'fila';
    END IF;
    IF r->'ajustar_costo'='true'::jsonb AND consentimiento->'acepta_costo' IS DISTINCT FROM 'true'::jsonb THEN
      RAISE EXCEPTION 'Confirma el cambio de costo de la fila %.',r->>'fila';
    END IF;
    IF r->'rectifica'='true'::jsonb AND consentimiento->'acepta_rectificacion' IS DISTINCT FROM 'true'::jsonb THEN
      RAISE EXCEPTION 'Confirma la rectificación del conteo anterior de la fila %.',r->>'fila';
    END IF;
    producto:=(r->>'producto')::bigint;
    delta:=(r->>'delta')::numeric;
    costo:=(r->>'costo')::numeric;
    movimiento:=NULL;
    lotes:='[]';
    IF delta<0 THEN
      FOR parte IN SELECT value FROM jsonb_array_elements(r->'partes') WHERE value->>'lote' IS NOT NULL LOOP
        UPDATE public.inventario_lotes SET cantidad_disponible=cantidad_disponible-(parte->>'cantidad')::numeric
          WHERE clinica_id=p_clinica AND inventario_id=producto AND id=(parte->>'lote')::bigint
          AND cantidad_disponible>=(parte->>'cantidad')::numeric;
        IF NOT FOUND THEN RAISE EXCEPTION 'Cambió la disponibilidad de un lote. Vuelve a revisar.'; END IF;
      END LOOP;
    ELSIF delta>0 AND costo IS NOT NULL THEN
      -- Mantener el costo de cada partida trasladada, sin generar una compra ficticia.
      FOR parte IN SELECT value FROM jsonb_array_elements(CASE WHEN motivo='traslado' THEN r->'partes'
        ELSE jsonb_build_array(jsonb_build_object('cantidad',delta,'costo',costo)) END) LOOP
        INSERT INTO public.inventario_lotes(clinica_id,inventario_id,lote,fecha_ingreso,cantidad_inicial,cantidad_disponible,costo_unitario)
          VALUES(p_clinica,producto,'Conteo · '||left(id_carga::text,8)||' · fila '||(r->>'fila'),p_fecha,
            (parte->>'cantidad')::numeric,(parte->>'cantidad')::numeric,(parte->>'costo')::numeric) RETURNING id INTO nuevo_lote;
        lotes:=lotes||jsonb_build_array(nuevo_lote);
      END LOOP;
    END IF;
    IF delta<>0 THEN
      detalle:=CASE motivo WHEN 'muestra' THEN 'Ajuste por muestra' WHEN 'obsoleto' THEN 'Ajuste por obsolescencia'
        WHEN 'traslado' THEN 'Traslado entre productos' ELSE 'Ajuste por conteo físico' END
        ||' · '||left(id_carga::text,8)||' · fila '||(r->>'fila');
      INSERT INTO public.inventario_movimientos(clinica_id,inventario_id,fecha,tipo,cantidad,motivo,costo_unitario,valor_costo)
        VALUES(p_clinica,producto,p_fecha,CASE WHEN delta<0 THEN 'salida' ELSE 'entrada' END,abs(delta),detalle,
          costo,(r->>'importe')::numeric) RETURNING id,cantidad INTO movimiento,guardado;
      IF guardado IS DISTINCT FROM abs(delta) THEN RAISE EXCEPTION 'El movimiento pierde precisión.'; END IF;
    END IF;
    -- Si todas las unidades están valoradas por lotes, mantener el mismo promedio en el control mensual.
    -- En una ficha mixta el costo base también valora las unidades sueltas y no se debe sobrescribir.
    promedio:=NULL;
    IF r->'ajustar_costo'='true'::jsonb THEN
      costo_meta:=(r->>'costo_excel')::numeric;
      IF costo_meta IS NULL OR costo_meta<=0 OR r->'hay_posteriores' IS DISTINCT FROM 'false'::jsonb THEN
        RAISE EXCEPTION 'No es posible valorar el saldo en la fila %.',r->>'fila';
      END IF;
      IF (r->>'valor_proyectado')::numeric IS DISTINCT FROM (r->>'valor_excel')::numeric THEN
        UPDATE public.inventario_lotes SET costo_conciliado=costo_meta
          WHERE clinica_id=p_clinica AND inventario_id=producto AND cantidad_disponible>0 AND fecha_ingreso<=p_fecha
            AND coalesce(costo_conciliado,costo_unitario) IS DISTINCT FROM costo_meta;
      END IF;
      promedio:=costo_meta;
    ELSIF delta<>0 AND (r->>'nuevo')::numeric>0 THEN
      SELECT round(sum(cantidad_disponible*coalesce(costo_conciliado,costo_unitario))/sum(cantidad_disponible),4) INTO promedio
      FROM public.inventario_lotes WHERE clinica_id=p_clinica AND inventario_id=producto
      HAVING sum(cantidad_disponible)=(r->>'nuevo')::numeric;
    END IF;
    -- El saldo final conserva todas las operaciones posteriores, aun al reparar solo la ficha.
    UPDATE public.inventario SET stock_actual=(r->>'nuevo')::numeric,
      costo_unitario=coalesce(promedio,costo_unitario)
      WHERE clinica_id=p_clinica AND id=producto RETURNING stock_actual INTO guardado;
    IF NOT FOUND OR guardado IS DISTINCT FROM (r->>'nuevo')::numeric THEN RAISE EXCEPTION 'No se pudo conservar el saldo de la ficha.'; END IF;
    IF integral AND r->'hay_posteriores'='false'::jsonb THEN
      SELECT v.valor INTO valor_guardado FROM public._valoracion_fisica(p_clinica,producto) v;
      IF valor_guardado IS DISTINCT FROM (r->>'valor_excel')::numeric THEN
        RAISE EXCEPTION 'El valor final de la fila % no coincide con el Excel. No se guardó la conciliación.',r->>'fila';
      END IF;
      r:=r||jsonb_build_object('valor_guardado',valor_guardado);
    END IF;
    aplicadas:=aplicadas||jsonb_build_array(r||jsonb_build_object('motivo',motivo,'movimiento',movimiento,'lotes_creados',lotes));
  END LOOP;
  INSERT INTO public.conciliaciones_fisicas(id,clinica_id,fecha,revision,solicitud,filas,creado_por)
    VALUES(id_carga,p_clinica,p_fecha,v_revision,firma,aplicadas,auth.uid());
  RETURN jsonb_build_object('id',id_carga,'revision',v_revision,'filas',aplicadas);
END $$;
REVOKE ALL ON FUNCTION public.conciliar_inventario_fisico(bigint,date,jsonb,boolean,text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.conciliar_inventario_fisico(bigint,date,jsonb,boolean,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
SELECT to_regprocedure('public.conciliar_inventario_fisico(bigint,date,jsonb,boolean,text,jsonb)') IS NOT NULL AS conciliacion_fisica_lista,
  to_regprocedure('public._valoracion_fisica(bigint,bigint)') IS NOT NULL AS valoracion_excel_lista;
