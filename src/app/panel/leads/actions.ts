"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePanelAccess } from "@/lib/gate";
import { deleteGoogleEventsForContact } from "@/lib/integrations/store";
import {
  financingStatusLabels, leadDbError, newLeadSchema, parseVehicleRef, purposeLabels, stages, wantsSchema,
  type Purpose, type Stage,
} from "@/lib/leads";

export type FormState = { errors?: Record<string, string>; ok?: string };

const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

function refresh(id?: string) {
  revalidatePath("/panel/leads");
  if (id) revalidatePath(`/panel/leads/${id}`);
}

export async function createLead(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = newLeadSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message;
    return { errors };
  }
  const d = parsed.data;
  const ref = d.vehicleId ? { vehicleId: d.vehicleId } : parseVehicleRef(d.firstMessage);
  const note = [d.firstMessage && `Primer mensaje: ${d.firstMessage}`, d.note].filter(Boolean).join("\n\n") || null;

  const { supabase, active } = await requirePanelAccess();
  const { data, error } = await supabase.rpc("create_lead", {
    p_org: active.org_id, p_full_name: d.fullName ?? null, p_phone: d.phone, p_source: d.source,
    p_vehicle: ref.vehicleId ?? null, p_share_code: ref.shareCode ?? null, p_note: note,
  });
  if (error) return { errors: { form: leadDbError(error) } };
  refresh();
  redirect(`/panel/leads/${data as string}`);
}

/** Cambio de etapa con los datos que cada etapa exige (la base vuelve a validar). */
export async function moveLead(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const stage = String(formData.get("stage") ?? "") as Stage;
  if (!isUuid(id) || !stages.includes(stage)) return { errors: { form: "Etapa inválida" } };

  const patch: Record<string, unknown> = { stage };
  const next = String(formData.get("nextActionAt") ?? "");
  if (next) {
    const d = new Date(`${next}T09:00:00-05:00`);
    if (Number.isNaN(d.getTime())) return { errors: { nextActionAt: "Fecha inválida" } };
    patch.next_action_at = d.toISOString();
  }
  if (stage === "buscando") {
    const w = wantsSchema.safeParse(Object.fromEntries([...formData].filter(([k]) => k.startsWith("w_")).map(([k, v]) => [k.slice(2), v])));
    if (!w.success) return { errors: { wants: "Revisa los criterios de búsqueda" } };
    if (Object.keys(w.data).length === 0) return { errors: { wants: "Indica al menos qué tipo de carro o presupuesto busca" } };
    if (!next) return { errors: { nextActionAt: "Fija una fecha de seguimiento" } };
    patch.wants = w.data;
  }
  if (stage === "perdido") {
    const reason = String(formData.get("lostReason") ?? "").trim();
    if (!reason) return { errors: { lostReason: "Indica el motivo" } };
    patch.lost_reason = reason.slice(0, 200);
  }
  if (stage === "vendido") {
    const price = Number(String(formData.get("soldPrice") ?? "").replace(/\D/g, "")) || null;
    if (!price) return { errors: { soldPrice: "Indica el precio final de venta" } };
    patch.sold_price_cop = price;
  }
  if (stage === "financiacion") {
    const entity = String(formData.get("financingEntity") ?? "").trim();
    const status = String(formData.get("financingStatus") ?? "por_radicar");
    const amount = Number(String(formData.get("financingAmount") ?? "").replace(/\D/g, "")) || null;
    if (!entity) return { errors: { financingEntity: "Indica la entidad" } };
    if (!(status in financingStatusLabels)) return { errors: { financingStatus: "Estado inválido" } };
    Object.assign(patch, { financing_entity: entity.slice(0, 80), financing_status: status, financing_amount_cop: amount });
  }

  const { supabase } = await requirePanelAccess();
  const { data, error } = await supabase.from("leads").update(patch).eq("id", id).select("id");
  if (error) return { errors: { form: leadDbError(error) } };
  if (!data?.length) return { errors: { form: "No tienes permiso para mover este lead" } };
  refresh(id);
  return { ok: "Etapa actualizada" };
}

/** Selector rápido desde el tablero: solo etapas que no piden datos extra. */
export async function quickMove(id: string, stage: Stage): Promise<{ error?: string; needsDetail?: boolean }> {
  if (!isUuid(id) || !stages.includes(stage)) return { error: "Etapa inválida" };
  if (stage === "buscando" || stage === "perdido" || stage === "financiacion") return { needsDetail: true };
  const { supabase } = await requirePanelAccess();
  const { data, error } = await supabase.from("leads").update({ stage }).eq("id", id).select("id");
  if (error) return { error: leadDbError(error) };
  if (!data?.length) return { error: "No tienes permiso para mover este lead" };
  refresh(id);
  return {};
}

export async function addNote(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const body = String(formData.get("body") ?? "").trim();
  const kind = String(formData.get("kind") ?? "nota");
  if (!isUuid(id) || !body || !["nota", "llamada", "cita", "tarea"].includes(kind)) return { errors: { body: "Escribe la nota" } };
  const { supabase, user } = await requirePanelAccess();
  const { error } = await supabase.from("lead_activities").insert({ lead_id: id, kind, body: body.slice(0, 2000), user_id: user.id });
  if (error) return { errors: { form: leadDbError(error) } };
  const next = String(formData.get("nextActionAt") ?? "");
  if (next) await supabase.from("leads").update({ next_action_at: new Date(`${next}T09:00:00-05:00`).toISOString() }).eq("id", id);
  refresh(id);
  return { ok: "Guardado" };
}

export async function recordConsent(target: "lead" | "contact", id: string, _: FormState, formData: FormData): Promise<FormState> {
  const purposes = formData.getAll("purposes").map(String).filter((p): p is Purpose => p in purposeLabels);
  const evidence = String(formData.get("evidence") ?? "").trim();
  const channel = String(formData.get("channel") ?? "whatsapp");
  if (!isUuid(id)) return { errors: { form: "Lead inválido" } };
  if (!purposes.includes("gestion_venta")) return { errors: { purposes: "La atención de su solicitud es obligatoria" } };
  if (evidence.length < 2) return { errors: { evidence: "Pega lo que respondió el cliente o describe cómo aceptó" } };
  if (!["whatsapp", "llamada", "presencial", "email"].includes(channel)) return { errors: { channel: "Canal inválido" } };
  const { supabase } = await requirePanelAccess();
  const { error } = target === "lead"
    ? await supabase.rpc("record_lead_consent", { p_lead: id, p_purposes: purposes, p_channel: channel, p_evidence: evidence })
    : await supabase.rpc("record_contact_consent", { p_contact: id, p_purposes: purposes, p_channel: channel, p_evidence: evidence });
  if (error) return { errors: { form: leadDbError(error) } };
  if (target === "lead") refresh(id); else { refresh(); revalidatePath(`/panel/contactos/${id}`); }
  return { ok: "Autorización registrada" };
}

export async function revokeConsent(contactId: string, channel: string): Promise<{ error?: string }> {
  if (!isUuid(contactId) || !["whatsapp", "llamada", "presencial", "email"].includes(channel)) return { error: "Datos inválidos" };
  const { supabase } = await requirePanelAccess();
  const { error } = await supabase.rpc("revoke_contact_consents", { p_contact: contactId, p_channel: channel });
  if (error) return { error: leadDbError(error) };
  refresh();
  revalidatePath(`/panel/contactos/${contactId}`);
  return {};
}

/** Supresión pedida por el titular: irreversible. La UI pide escribir SUPRIMIR. */
export async function suppressContact(contactId: string, _: FormState, formData: FormData): Promise<FormState> {
  if (String(formData.get("confirm") ?? "").trim().toUpperCase() !== "SUPRIMIR") {
    return { errors: { confirm: "Escribe SUPRIMIR para confirmar" } };
  }
  const channel = String(formData.get("channel") ?? "whatsapp");
  const notes = String(formData.get("notes") ?? "").trim().slice(0, 500) || null;
  if (!isUuid(contactId) || !["whatsapp", "llamada", "presencial", "email"].includes(channel)) return { errors: { form: "Datos inválidos" } };
  const { supabase } = await requirePanelAccess();
  // Solo si el usuario puede ver el contacto (RLS); luego borra eventos de Google.
  const { data: visible } = await supabase.from("contacts").select("id").eq("id", contactId).maybeSingle();
  if (visible) await deleteGoogleEventsForContact(contactId).catch(() => {});
  const { error } = await supabase.rpc("anonymize_contact", { p_contact: contactId, p_channel: channel, p_notes: notes });
  if (error) return { errors: { form: leadDbError(error) } };
  refresh();
  redirect("/panel/leads?suprimido=1");
}

/** Publica en la red lo que busca el cliente, sin sus datos. */
export async function publishRequest(leadId: string): Promise<{ error?: string }> {
  if (!isUuid(leadId)) return { error: "Lead inválido" };
  const { supabase } = await requirePanelAccess();
  const { error } = await supabase.rpc("publish_lead_request", { p_lead: leadId });
  if (error) return { error: leadDbError(error) };
  refresh(leadId);
  return {};
}

/** Abrir un pedido de otro aliado deja constancia (no elusión). */
export async function openRequest(requestId: string): Promise<{ error?: string }> {
  if (!isUuid(requestId)) return { error: "Pedido inválido" };
  const { supabase, active } = await requirePanelAccess();
  const { error } = await supabase.rpc("mark_request_viewed", { p_request: requestId, p_org: active.org_id });
  if (error) return { error: leadDbError(error) };
  revalidatePath("/panel/leads/pedidos");
  return {};
}
