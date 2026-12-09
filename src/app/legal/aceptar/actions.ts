"use server";
import { redirect } from "next/navigation";
import { activeMembership } from "@/lib/gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientMeta } from "@/lib/request-meta";

export async function acceptLegal(_: { error?: string }, formData: FormData): Promise<{ error?: string }> {
  const { supabase, user, active } = await activeMembership();
  if (!active || active.needs_mfa) redirect("/panel");

  // Los documentos a aceptar se recalculan en el servidor; el formulario solo
  // confirma que cada casilla fue marcada.
  const { data: pending, error } = await supabase.rpc("pending_legal_documents", { p_org: active.org_id });
  if (error) return { error: "No pudimos cargar los documentos." };
  const ids = (pending ?? []).map((d: { id: string }) => d.id);
  const checked = formData.getAll("doc").map(String);
  if (!ids.every((id: string) => checked.includes(id))) return { error: "Debes marcar todos los documentos." };

  const { ip, userAgent } = await clientMeta();
  const { error: recError } = await createAdminClient().rpc("record_legal_acceptance", {
    p_user: user.id, p_org: active.org_id, p_document_ids: ids, p_ip: ip, p_user_agent: userAgent,
  });
  if (recError) return { error: "No pudimos guardar tu aceptación. Intenta de nuevo." };
  redirect("/panel");
}
