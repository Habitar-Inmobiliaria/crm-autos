import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv, serverEnv } from "@/lib/env";

/**
 * Cliente con llave de servicio: SALTA el RLS. Usarlo solo para operaciones
 * que la base restringe a service_role (p. ej. registrar aceptaciones legales
 * con la IP del borde). Nunca para leer datos a nombre de un usuario.
 */
export function createAdminClient() {
  return createClient(publicEnv.supabaseUrl(), serverEnv.supabaseServiceRoleKey(), {
    db: { schema: "app" },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
