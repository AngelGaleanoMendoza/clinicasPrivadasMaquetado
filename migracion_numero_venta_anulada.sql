-- Volver a usar el número de factura de una venta anulada.
-- Hasta ahora el número de venta era único entre TODAS las ventas de la
-- empresa, incluidas las anuladas: al anular una factura y querer registrarla
-- de nuevo con su mismo número salía «duplicate key ... idx_ventas_numero».
-- Desde aquí el número es único solo entre las ventas vigentes; las anuladas
-- quedan en el historial con su número.
-- Ejecutar completo en el SQL Editor de Supabase. Se puede ejecutar más de una vez.
BEGIN;

DO $$
BEGIN
  -- Si ya se permiten números repetidos (migracion_numero_venta_repetido.sql),
  -- el índice no es único y no se vuelve a exigir.
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'idx_ventas_numero'
      AND indexdef NOT ILIKE 'CREATE UNIQUE%') THEN
    DROP INDEX IF EXISTS public.idx_ventas_numero;
    CREATE UNIQUE INDEX idx_ventas_numero ON public.ventas (clinica_id, numero) WHERE estado <> 'anulada';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT indexdef LIKE '%WHERE%anulada%' OR indexdef NOT ILIKE 'CREATE UNIQUE%' AS numero_de_anuladas_libre
FROM pg_indexes
WHERE schemaname = 'public' AND indexname = 'idx_ventas_numero';
