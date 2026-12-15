"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePanelAccess } from "@/lib/gate";
import { newTicketSchema, templateCodeByKind, ticketDbError, ticketUpdateSchema, type ItemStatus } from "@/lib/tickets";

export type FormState = { errors?: Record<string, string>; ok?: boolean };

function issues(error: { issues: { path: PropertyKey[]; message: string }[] }) {
  const errors: Record<string, string> = {};
  for (const i of error.issues) errors[String(i.path[0])] ??= i.message;
  return { errors };
}

const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);

export async function createTicket(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = newTicketSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return issues(parsed.error);
  const p = parsed.data;
  const { supabase, active } = await requirePanelAccess();
  if (active.role === "solo_lectura") return { errors: { form: "Tu rol no permite crear tickets" } };

  let templateId: number | null = null;
  const code = templateCodeByKind[p.kind];
  if (code) {
    const { data: tpl } = await supabase.from("ticket_templates").select("id")
      .eq("code", code).eq("is_active", true).order("version", { ascending: false }).limit(1).maybeSingle();
    templateId = tpl?.id ?? null;
  }

  const { data, error } = await supabase.from("tickets").insert({
    org_id: active.org_id, kind: p.kind, title: p.title, vehicle_id: p.vehicleId, lead_id: p.leadId,
    assigned_to: p.assignedTo, due_on: p.dueOn, template_id: templateId,
  }).select("id").single();
  if (error) return { errors: { form: ticketDbError(error) } };
  revalidatePath("/panel/tickets");
  revalidatePath(`/panel/inventario/${p.vehicleId}`);
  redirect(`/panel/tickets/${data.id}`);
}

export async function updateTicket(id: string, _: FormState, formData: FormData): Promise<FormState> {
  if (!isUuid(id)) return { errors: { form: "Ticket inválido" } };
  const parsed = ticketUpdateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return issues(parsed.error);
  const p = parsed.data;
  const { supabase } = await requirePanelAccess();
  const { data, error } = await supabase.from("tickets").update({
    status: p.status, assigned_to: p.assignedTo, due_on: p.dueOn,
    third_party_kind: p.thirdPartyKind, third_party_name: p.thirdPartyName, close_note: p.closeNote,
  }).eq("id", id).select("id");
  if (error) return { errors: { form: ticketDbError(error) } };
  if (!data?.length) return { errors: { form: "No tienes permiso para editar este ticket" } };
  revalidatePath(`/panel/tickets/${id}`);
  revalidatePath("/panel/tickets");
  return { ok: true };
}

export async function setItem(ticketId: string, itemId: string, status: ItemStatus, note: string | null): Promise<{ error?: string }> {
  if (!isUuid(ticketId) || !isUuid(itemId) || !["pendiente", "hecho", "no_aplica"].includes(status)) return { error: "Datos inválidos" };
  const clean = note?.trim().slice(0, 1000) || null;
  const { supabase } = await requirePanelAccess();
  const { data, error } = await supabase.from("ticket_items").update({ status, note: clean })
    .eq("id", itemId).eq("ticket_id", ticketId).select("id");
  if (error) return { error: error.message.includes("no_aplica") || error.code === "23514"
    ? "Un requisito obligatorio no puede marcarse como «no aplica»" : ticketDbError(error) };
  if (!data?.length) return { error: "No tienes permiso para cambiar este ticket" };
  revalidatePath(`/panel/tickets/${ticketId}`);
  return {};
}

export async function addItem(ticketId: string, label: string): Promise<{ error?: string }> {
  const clean = label.trim();
  if (!isUuid(ticketId) || clean.length < 2 || clean.length > 200) return { error: "Escribe un ítem de 2 a 200 caracteres" };
  const { supabase } = await requirePanelAccess();
  const { error } = await supabase.from("ticket_items").insert({ ticket_id: ticketId, label: clean, sort_order: 1000 });
  if (error) return { error: ticketDbError(error) };
  revalidatePath(`/panel/tickets/${ticketId}`);
  return {};
}

export async function addComment(ticketId: string, _: FormState, formData: FormData): Promise<FormState> {
  const body = String(formData.get("body") ?? "").trim();
  if (!isUuid(ticketId)) return { errors: { form: "Ticket inválido" } };
  if (body.length < 2 || body.length > 2000) return { errors: { body: "Escribe un comentario de 2 a 2.000 caracteres" } };
  const { supabase } = await requirePanelAccess();
  const { error } = await supabase.from("ticket_events").insert({ ticket_id: ticketId, event: "comentario", body });
  if (error) return { errors: { form: error.code === "42501" ? "Tu rol no permite comentar" : ticketDbError(error) } };
  revalidatePath(`/panel/tickets/${ticketId}`);
  return { ok: true };
}
