"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePanelAccess } from "@/lib/gate";
import { leadDbError, sourceLabels, type Source } from "@/lib/leads";
import { mobileCoSchema } from "@/lib/validation";
import type { FormState } from "../leads/actions";

const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const channels = ["whatsapp", "llamada", "presencial", "email", "sms"] as const;

const contactSchema = z.object({
  phone: mobileCoSchema,
  fullName: z.string().trim().max(120).optional().transform((v) => v || null),
  email: z.union([z.literal(""), z.string().trim().email("Correo inválido").max(200)]).optional().transform((v) => v || null),
  source: z.enum(Object.keys(sourceLabels) as [Source, ...Source[]]),
});

function issues(e: z.ZodError) {
  const errors: Record<string, string> = {};
  for (const i of e.issues) errors[String(i.path[0])] ??= i.message;
  return errors;
}

export async function createContact(_: FormState, formData: FormData): Promise<FormState> {
  const p = contactSchema.safeParse(Object.fromEntries(formData));
  if (!p.success) return { errors: issues(p.error) };
  const { supabase, active, user } = await requirePanelAccess();
  const { data, error } = await supabase.from("contacts").insert({
    org_id: active.org_id, phone_e164: p.data.phone, full_name: p.data.fullName, email: p.data.email,
    source: p.data.source, created_by: user.id,
  }).select("id").single();
  if (error?.code === "23505") return { errors: { phone: "Ya tienes un contacto con ese celular" } };
  if (error) return { errors: { form: leadDbError(error) } };
  revalidatePath("/panel/contactos");
  redirect(`/panel/contactos/${data.id}`);
}

export async function updateContact(id: string, _: FormState, formData: FormData): Promise<FormState> {
  const p = contactSchema.pick({ fullName: true, email: true }).safeParse(Object.fromEntries(formData));
  if (!isUuid(id)) return { errors: { form: "Contacto inválido" } };
  if (!p.success) return { errors: issues(p.error) };
  const { supabase } = await requirePanelAccess();
  const { data, error } = await supabase.from("contacts").update({ full_name: p.data.fullName, email: p.data.email })
    .eq("id", id).is("deleted_at", null).select("id");
  if (error) return { errors: { form: leadDbError(error) } };
  if (!data?.length) return { errors: { form: "No tienes permiso para editar este contacto" } };
  revalidatePath(`/panel/contactos/${id}`);
  return { ok: "Guardado" };
}

/** Registra una comunicación. Una oferta enviada pasa por la guardia de Ley 2300 en la base. */
export async function logCommunication(contactId: string, _: FormState, formData: FormData): Promise<FormState> {
  const direction = String(formData.get("direction") ?? "saliente");
  const channel = String(formData.get("channel") ?? "whatsapp");
  const kind = String(formData.get("kind") ?? "servicio");
  const summary = String(formData.get("summary") ?? "").trim();
  const leadId = String(formData.get("leadId") ?? "");
  if (!isUuid(contactId)) return { errors: { form: "Contacto inválido" } };
  if (!["entrante", "saliente"].includes(direction)) return { errors: { direction: "Inválido" } };
  if (!(channels as readonly string[]).includes(channel)) return { errors: { channel: "Canal inválido" } };
  if (!["servicio", "comercial", "transaccional"].includes(kind)) return { errors: { kind: "Tipo inválido" } };
  if (!summary) return { errors: { summary: "Resume qué se habló" } };
  if (leadId && !isUuid(leadId)) return { errors: { leadId: "Lead inválido" } };
  const { supabase, active, user } = await requirePanelAccess();
  const { error } = await supabase.from("communications").insert({
    org_id: active.org_id, contact_id: contactId, channel, kind, direction, summary: summary.slice(0, 2000),
    lead_id: leadId || null, sent_by: user.id, sent_at: new Date().toISOString(),
  });
  if (error) return { errors: { form: leadDbError(error) } };
  revalidatePath(`/panel/contactos/${contactId}`);
  if (leadId) revalidatePath(`/panel/leads/${leadId}`);
  return { ok: "Comunicación registrada" };
}

export async function newLeadForContact(contactId: string): Promise<{ error?: string }> {
  if (!isUuid(contactId)) return { error: "Contacto inválido" };
  const { supabase, active } = await requirePanelAccess();
  const { data: c } = await supabase.from("contacts").select("full_name, phone_e164, source").eq("id", contactId).maybeSingle();
  if (!c?.phone_e164) return { error: "El contacto no tiene celular" };
  const { data, error } = await supabase.rpc("create_lead", {
    p_org: active.org_id, p_full_name: c.full_name, p_phone: c.phone_e164, p_source: c.source,
  });
  if (error) return { error: leadDbError(error) };
  redirect(`/panel/leads/${data as string}`);
}
