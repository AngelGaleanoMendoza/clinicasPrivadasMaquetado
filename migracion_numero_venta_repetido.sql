-- Permitir números de factura repetidos en ventas.
-- Antes, dos ventas vigentes no podían tener el mismo número y la app no
-- dejaba guardar. Ahora la app compara las dos ventas, pide confirmar y deja
-- la venta marcada como «Número repetido» (con un filtro para revisarlas).
-- El índice idx_ventas_numero se conserva para buscar rápido, pero ya no exige
-- números únicos. Ejecutar completo en el SQL Editor de Supabase.
-- Se puede ejecutar más de una vez sin daño.
BEGIN;

ALTER TABLE public.ventas DROP CONSTRAINT IF EXISTS ventas_clinica_id_numero_key;
DROP INDEX IF EXISTS public.idx_ventas_numero;
CREATE INDEX idx_ventas_numero ON public.ventas (clinica_id, numero);

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Ningún índice único sobre (clinica_id, numero) en ventas.
SELECT NOT EXISTS (
  SELECT 1 FROM pg_index x
  JOIN pg_class t ON t.oid = x.indrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public' AND t.relname = 'ventas' AND x.indisunique
    AND (SELECT array_agg(a.attname::text ORDER BY a.attname) FROM pg_attribute a
         WHERE a.attrelid = t.oid AND a.attnum = ANY(x.indkey)) = ARRAY['clinica_id','numero']
) AS numeros_repetidos_permitidos;
