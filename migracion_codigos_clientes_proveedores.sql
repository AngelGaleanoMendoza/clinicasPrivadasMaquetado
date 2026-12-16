-- ============================================================
-- Códigos únicos de clientes y proveedores (empresa médica).
--
-- - Cada cliente recibe un código CLI-0001, CLI-0002… y cada proveedor
--   PRV-0001, PRV-0002…, numerados por empresa (cada clínica o empresa
--   lleva su propia numeración).
-- - Los que ya existen reciben su código ahora, en el orden en que se
--   registraron. Los nuevos lo reciben solos al guardarse, también los que
--   llegan por la importación de Excel.
-- - Un código no se repite dentro de la misma empresa (índice único, sin
--   distinguir mayúsculas). Se puede cambiar a mano por otro libre; si se
--   deja vacío, se conserva el que tenía.
--
-- Requiere migracion_compras_proveedores.sql (proveedores) y
-- migracion_contabilidad.sql (clientes_comerciales). Se puede ejecutar más
-- de una vez sin daño.
-- ============================================================

ALTER TABLE public.clientes_comerciales ADD COLUMN IF NOT EXISTS codigo text;
ALTER TABLE public.proveedores          ADD COLUMN IF NOT EXISTS codigo text;

-- CLI + 7 → CLI-0007 (desde 10 000 sigue sin recortar: CLI-10000).
CREATE OR REPLACE FUNCTION public._codigo_numerado(p_prefijo text, p_numero integer)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT p_prefijo || '-' || CASE WHEN length(p_numero::text) < 4 THEN lpad(p_numero::text, 4, '0') ELSE p_numero::text END;
$$;

-- Asigna el siguiente código libre al guardar sin código. Un candado por
-- empresa y tabla evita que dos altas simultáneas tomen el mismo número.
CREATE OR REPLACE FUNCTION public.asignar_codigo_entidad()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_prefijo text := TG_ARGV[0];
  v_siguiente integer;
BEGIN
  IF TG_OP = 'UPDATE' AND nullif(btrim(coalesce(NEW.codigo, '')), '') IS NULL THEN
    NEW.codigo := OLD.codigo;
  END IF;
  IF nullif(btrim(coalesce(NEW.codigo, '')), '') IS NOT NULL THEN
    NEW.codigo := upper(btrim(NEW.codigo));
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(TG_TABLE_NAME || ':' || NEW.clinica_id::text, 0));
  EXECUTE format('SELECT coalesce(max((substring(codigo from %L))::integer), 0) + 1 FROM public.%I WHERE clinica_id = $1',
                 '^' || v_prefijo || '-([0-9]+)$', TG_TABLE_NAME)
    INTO v_siguiente USING NEW.clinica_id;
  NEW.codigo := public._codigo_numerado(v_prefijo, v_siguiente);
  RETURN NEW;
END $$;

-- Los que ya existen: su código en el orden en que se registraron.
WITH base AS (
  SELECT clinica_id, coalesce(max((substring(codigo from '^CLI-([0-9]+)$'))::integer), 0) AS ultimo
  FROM public.clientes_comerciales GROUP BY clinica_id
), nuevos AS (
  SELECT c.id, public._codigo_numerado('CLI', (b.ultimo + row_number() OVER (PARTITION BY c.clinica_id ORDER BY c.id))::integer) AS codigo
  FROM public.clientes_comerciales c JOIN base b USING (clinica_id)
  WHERE nullif(btrim(coalesce(c.codigo, '')), '') IS NULL
)
UPDATE public.clientes_comerciales t SET codigo = n.codigo FROM nuevos n WHERE t.id = n.id;

WITH base AS (
  SELECT clinica_id, coalesce(max((substring(codigo from '^PRV-([0-9]+)$'))::integer), 0) AS ultimo
  FROM public.proveedores GROUP BY clinica_id
), nuevos AS (
  SELECT p.id, public._codigo_numerado('PRV', (b.ultimo + row_number() OVER (PARTITION BY p.clinica_id ORDER BY p.id))::integer) AS codigo
  FROM public.proveedores p JOIN base b USING (clinica_id)
  WHERE nullif(btrim(coalesce(p.codigo, '')), '') IS NULL
)
UPDATE public.proveedores t SET codigo = n.codigo FROM nuevos n WHERE t.id = n.id;

UPDATE public.clientes_comerciales SET codigo = upper(btrim(codigo)) WHERE codigo <> upper(btrim(codigo));
UPDATE public.proveedores          SET codigo = upper(btrim(codigo)) WHERE codigo <> upper(btrim(codigo));

-- Nunca dos iguales en la misma empresa, y siempre con código.
CREATE UNIQUE INDEX IF NOT EXISTS clientes_comerciales_codigo_unico ON public.clientes_comerciales (clinica_id, upper(codigo));
CREATE UNIQUE INDEX IF NOT EXISTS proveedores_codigo_unico          ON public.proveedores (clinica_id, upper(codigo));
ALTER TABLE public.clientes_comerciales ALTER COLUMN codigo SET NOT NULL;
ALTER TABLE public.proveedores          ALTER COLUMN codigo SET NOT NULL;

DROP TRIGGER IF EXISTS codigo_cliente_comercial ON public.clientes_comerciales;
CREATE TRIGGER codigo_cliente_comercial BEFORE INSERT OR UPDATE OF codigo ON public.clientes_comerciales
  FOR EACH ROW EXECUTE FUNCTION public.asignar_codigo_entidad('CLI');
DROP TRIGGER IF EXISTS codigo_proveedor ON public.proveedores;
CREATE TRIGGER codigo_proveedor BEFORE INSERT OR UPDATE OF codigo ON public.proveedores
  FOR EACH ROW EXECUTE FUNCTION public.asignar_codigo_entidad('PRV');

NOTIFY pgrst, 'reload schema';

-- Verificación: debe salir una fila por tabla con sin_codigo = 0 y repetidos = 0.
SELECT 'clientes' AS tabla, count(*) AS total, count(*) FILTER (WHERE nullif(btrim(codigo), '') IS NULL) AS sin_codigo,
       count(*) - count(DISTINCT (clinica_id, upper(codigo))) AS repetidos
FROM public.clientes_comerciales
UNION ALL
SELECT 'proveedores', count(*), count(*) FILTER (WHERE nullif(btrim(codigo), '') IS NULL),
       count(*) - count(DISTINCT (clinica_id, upper(codigo)))
FROM public.proveedores;
