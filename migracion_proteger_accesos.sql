-- ============================================================
-- Proteger accesos: quién puede cambiar usuarios y archivos de pacientes.
--
-- Qué cierra:
-- - La política de profiles dejaba a cada empleado editar su propia fila completa
--   y las de sus compañeros. Desde la consola del navegador podía pasarse a otra
--   clínica, darse todos los permisos o quedar como Super Admin.
-- - El alta de usuarios usa el registro público de Supabase, así que cualquiera
--   puede crearse una cuenta. Sin pertenecer a ninguna clínica no veía datos, pero
--   sí podía listar, reemplazar y borrar los archivos del bucket Pacientes.
--
-- Cómo queda:
-- - Usuarios: solo el Super Admin los crea, cambia o borra. Un empleado solo
--   actualiza, en su propia fila, su último acceso y su contador de intentos, que
--   es lo único que la aplicación hace por él.
-- - Archivos: solo personal con clínica asignada, o el Super Admin.
--
-- No afecta al SQL Editor ni a las funciones del servidor (no llevan usuario en
-- sesión). Se puede ejecutar más de una vez sin daño.
-- ============================================================

-- 1. ¿La sesión es de alguien que trabaja aquí? A propósito no mira la red de la
-- clínica: de eso ya se encarga get_my_clinica_id() con los datos.
CREATE OR REPLACE FUNCTION public.es_personal()
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = '' AS $$
  SELECT public.is_superadmin() OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE auth.uid() IS NOT NULL AND p.clinica_id IS NOT NULL
      AND (p.id = auth.uid() OR lower(p.email) = lower(nullif(auth.jwt() ->> 'email', ''))));
$$;
REVOKE ALL ON FUNCTION public.es_personal() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.es_personal() TO authenticated;

-- 2. Candado en la propia tabla: vale aunque después se vuelva a crear una política
-- más abierta. Es una lista de lo permitido: una columna nueva nace protegida. Las
-- dos últimas son por si la tabla lleva una fecha de modificación automática.
CREATE OR REPLACE FUNCTION public.proteger_datos_de_acceso()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_libres CONSTANT text[] := ARRAY['ultimo_acceso', 'intentos_fallidos', 'bloqueado', 'updated_at', 'actualizado_en'];
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_superadmin() THEN
    IF TG_OP <> 'UPDATE' THEN
      RAISE EXCEPTION 'Solo el Super Admin puede crear o borrar usuarios.' USING ERRCODE = '42501';
    ELSIF (to_jsonb(NEW) - v_libres) IS DISTINCT FROM (to_jsonb(OLD) - v_libres) THEN
      RAISE EXCEPTION 'Solo el Super Admin puede cambiar los datos de un usuario.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_proteger_datos_de_acceso ON public.profiles;
CREATE TRIGGER trg_proteger_datos_de_acceso
  BEFORE INSERT OR UPDATE OR DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.proteger_datos_de_acceso();

-- 3. Políticas de usuarios. La de lectura no cambia.
DROP POLICY IF EXISTS "profiles_insert" ON public.profiles;
CREATE POLICY "profiles_insert" ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (public.is_superadmin());
DROP POLICY IF EXISTS "profiles_delete" ON public.profiles;
CREATE POLICY "profiles_delete" ON public.profiles FOR DELETE TO authenticated
  USING (public.is_superadmin());
DROP POLICY IF EXISTS "profiles_update" ON public.profiles;
CREATE POLICY "profiles_update" ON public.profiles FOR UPDATE TO authenticated
  USING (public.is_superadmin() OR id = auth.uid()
    OR lower(email) = lower(nullif(auth.jwt() ->> 'email', '')))
  WITH CHECK (public.is_superadmin() OR id = auth.uid()
    OR lower(email) = lower(nullif(auth.jwt() ->> 'email', '')));

-- 4. Archivos de pacientes. Si Supabase no dejara cambiarlas desde aquí, lo de
-- arriba queda aplicado igual y la verificación lo dice (politicas_archivos = 0).
DO $$
BEGIN
  DROP POLICY IF EXISTS "pacientes_leer"       ON storage.objects;
  DROP POLICY IF EXISTS "pacientes_subir"      ON storage.objects;
  DROP POLICY IF EXISTS "pacientes_reemplazar" ON storage.objects;
  DROP POLICY IF EXISTS "pacientes_borrar"     ON storage.objects;
  CREATE POLICY "pacientes_leer" ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'Pacientes' AND public.es_personal());
  CREATE POLICY "pacientes_subir" ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'Pacientes' AND public.es_personal());
  CREATE POLICY "pacientes_reemplazar" ON storage.objects FOR UPDATE TO authenticated
    USING (bucket_id = 'Pacientes' AND public.es_personal())
    WITH CHECK (bucket_id = 'Pacientes' AND public.es_personal());
  CREATE POLICY "pacientes_borrar" ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'Pacientes' AND public.es_personal());
EXCEPTION WHEN insufficient_privilege THEN
  RAISE WARNING 'Las políticas de archivos no se pudieron cambiar desde aquí: %', SQLERRM;
END $$;

-- Verificación: debe salir una fila con 1, 4, 4, «ninguna» y 0.
-- otras_politicas: reglas creadas a mano que podrían mantener el hueco abierto.
-- usuarios_sin_cuenta: perfiles cuyo correo nadie ha registrado todavía; quien se
-- registre con él entraría como esa persona.
-- super_admins: revisa que solo salgan personas que tú conoces.
SELECT
  (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.profiles'::regclass
     AND tgname = 'trg_proteger_datos_de_acceso')                                      AS candado_usuarios,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles'
     AND policyname IN ('profiles_select', 'profiles_insert', 'profiles_update', 'profiles_delete')) AS politicas_usuarios,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
     AND policyname LIKE 'pacientes\_%'
     AND coalesce(qual, '') || coalesce(with_check, '') LIKE '%es_personal%')          AS politicas_archivos,
  coalesce((SELECT string_agg(tablename || ': ' || policyname, ', ' ORDER BY tablename, policyname) FROM pg_policies
     WHERE (schemaname = 'public' AND tablename = 'profiles'
            AND policyname NOT IN ('profiles_select', 'profiles_insert', 'profiles_update', 'profiles_delete'))
        OR (schemaname = 'storage' AND tablename = 'objects'
            AND policyname NOT IN ('pacientes_leer', 'pacientes_subir', 'pacientes_reemplazar', 'pacientes_borrar'))),
     'ninguna')                                                                        AS otras_politicas,
  (SELECT count(*) FROM public.profiles p WHERE nullif(btrim(p.email), '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE lower(u.email) = lower(btrim(p.email)))) AS usuarios_sin_cuenta,
  (SELECT string_agg(coalesce(nombre, email), ', ' ORDER BY nombre) FROM public.profiles WHERE rol = 'superadmin') AS super_admins;
