import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

/** Personas a las que se puede asignar un ticket (todas menos solo lectura). */
export async function loadAssignees(supabase: Client, orgId: string) {
  const { data } = await supabase.from("memberships").select("user_id, role, users(full_name)")
    .eq("org_id", orgId).neq("role", "solo_lectura");
  return ((data ?? []) as unknown as { user_id: string; users: { full_name: string } | null }[])
    .map((m) => ({ id: m.user_id, name: m.users?.full_name ?? "Sin nombre" }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}
