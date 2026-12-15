"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { canManageTeam, requirePanelAccess } from "@/lib/gate";
import { ALLY_INVITE_COOKIE } from "@/lib/allies";

export async function createAllyInvitation(label: string): Promise<{ token?: string; error?: string }> {
  const { supabase, active } = await requirePanelAccess();
  if (!canManageTeam(active.role)) return { error: "Solo el dueño o un administrador puede invitar aliados" };
  const { data, error } = await supabase.rpc("create_ally_invitation", { p_org: active.org_id, p_label: label.slice(0, 80) || null });
  if (error) return { error: error.message };
  revalidatePath("/panel/aliados");
  return { token: data as string };
}

export async function revokeAllyInvitation(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const { supabase } = await requirePanelAccess();
  const { error } = await supabase.rpc("revoke_ally_invitation", { p_id: id });
  if (error) throw new Error(error.message);
  revalidatePath("/panel/aliados");
}

export async function requestNetworkJoin(): Promise<{ status?: string; error?: string }> {
  const { supabase, active } = await requirePanelAccess();
  if (!canManageTeam(active.role)) return { error: "Solo el dueño o un administrador puede pedir el ingreso" };
  const jar = await cookies();
  const token = jar.get(ALLY_INVITE_COOKIE)?.value ?? null;
  const { data, error } = await supabase.rpc("request_network_join", { p_org: active.org_id, p_token: token });
  if (error) return { error: error.message };
  if (token) jar.delete(ALLY_INVITE_COOKIE);
  revalidatePath("/panel/aliados");
  return { status: data as string };
}
