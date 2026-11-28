-- N.º de recibo en los cobros a clientes (Contabilidad → Ventas → Registrar cobro).
-- Ejecutar completo en el SQL Editor de Supabase, después de migracion_contabilidad.sql.
-- Se puede ejecutar más de una vez sin daño. La tabla venta_cobros ya tiene RLS:
-- la columna nueva queda protegida por las mismas políticas.
BEGIN;

ALTER TABLE public.venta_cobros ADD COLUMN IF NOT EXISTS numero_recibo text;

ALTER TABLE public.venta_cobros DROP CONSTRAINT IF EXISTS venta_cobros_numero_recibo_check;
ALTER TABLE public.venta_cobros ADD CONSTRAINT venta_cobros_numero_recibo_check
  CHECK (numero_recibo IS NULL OR (length(numero_recibo) BETWEEN 1 AND 40 AND numero_recibo !~ '[<>[:cntrl:]]'));

-- Buscar un recibo dentro de la empresa.
CREATE INDEX IF NOT EXISTS idx_venta_cobros_recibo
  ON public.venta_cobros (clinica_id, lower(numero_recibo)) WHERE numero_recibo IS NOT NULL;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT count(*) = 1 AS recibo_en_cobros_listo
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'venta_cobros' AND column_name = 'numero_recibo';
