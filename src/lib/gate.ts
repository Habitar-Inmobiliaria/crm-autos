import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "owner" | "admin" | "asesor" | "solo_lectura";
export type Membership = {
  org_id: string;
  org_name: string;
  org_slug: string;
  role: Role;
  needs_mfa: boolean;
};

export const ACTIVE_ORG_COOKIE = "org";

/**
 * Orden de las puertas antes de entrar al panel:
 *   1. sesión            → /ingresar
 *   2. organización      → /bienvenida (crear) o invitación
 *   3. MFA (owner/admin) → /seguridad/mfa   (H-04; la base también lo exige)
 *   4. textos legales cargados → /legal/no-disponible (falla cerrada)
 *   5. aceptación legal  → /legal/aceptar   (H-03)
 * La seguridad real está en la base (RLS); esto solo enruta.
 */
export async function requirePanelAccess() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/ingresar");

  const { data: memberships, error } = await supabase.rpc("my_memberships");
  if (error) throw error;
  const list = (memberships ?? []) as Membership[];
  if (list.length === 0) redirect("/bienvenida");

  const cookieOrg = (await cookies()).get(ACTIVE_ORG_COOKIE)?.value;
  const active = list.find((m) => m.org_id === cookieOrg) ?? list[0];

  if (active.needs_mfa) redirect("/seguridad/mfa");

  // Falla cerrada: si falta cargar un texto legal exigido, nadie entra al panel.
  const { data: missing, error: missingError } = await supabase.rpc("missing_legal_kinds", {
    p_org: active.org_id,
  });
  if (missingError) throw missingError;
  if (((missing as string[] | null) ?? []).length > 0) redirect("/legal/no-disponible");

  const { data: pending, error: pendingError } = await supabase.rpc("pending_legal_documents", {
    p_org: active.org_id,
  });
  if (pendingError) throw pendingError;
  if ((pending ?? []).length > 0) redirect("/legal/aceptar");

  return { supabase, user, memberships: list, active };
}

export async function requireUser(next?: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(next ? `/ingresar?next=${encodeURIComponent(next)}` : "/ingresar");
  return { supabase, user };
}

export async function activeMembership() {
  const { supabase, user } = await requireUser();
  const { data } = await supabase.rpc("my_memberships");
  const list = (data ?? []) as Membership[];
  const cookieOrg = (await cookies()).get(ACTIVE_ORG_COOKIE)?.value;
  return { supabase, user, memberships: list, active: list.find((m) => m.org_id === cookieOrg) ?? list[0] };
}

export const canManageTeam = (role: Role) => role === "owner" || role === "admin";
