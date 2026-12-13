import "server-only";
import { createClient as createSupabase } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";

/**
 * Cliente anónimo sin cookies para páginas públicas (ficha y web).
 * Solo ve lo que la base concede a `anon`: vistas públicas y funciones
 * que ya filtran por vehículos publicados.
 */
export function createPublicClient() {
  return createSupabase(publicEnv.supabaseUrl(), publicEnv.supabaseAnonKey(), {
    db: { schema: "app" },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
