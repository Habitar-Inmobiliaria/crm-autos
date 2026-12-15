"use server";
import { revalidatePath } from "next/cache";
import { appUrl } from "@/config/brand";
import { requirePanelAccess } from "@/lib/gate";
import { createCalendarEvent, deleteCalendarEvent } from "@/lib/integrations/google";
import { bogotaDate, messageDbError } from "@/lib/integrations/messages";
import { dispatch, googleAccessToken, type QueuedMessage } from "@/lib/integrations/store";
import { leadDbError } from "@/lib/leads";

export type FormState = { errors?: Record<string, string>; ok?: string; warn?: string };
const isUuid = (v: string) => /^[0-9a-f-]{36}$/i.test(v);
const refresh = (id: string) => revalidatePath(`/panel/leads/${id}`);

// ---------------------------------------------------------------------
// Citas
// ---------------------------------------------------------------------
export async function createAppointment(leadId: string, _: FormState, fd: FormData): Promise<FormState> {
  if (!isUuid(leadId)) return { errors: { form: "Lead inválido" } };
  const start = bogotaDate(String(fd.get("date") ?? ""), String(fd.get("time") ?? ""));
  const minutes = Number(fd.get("duration") ?? 60);
  if (!start) return { errors: { date: "Fecha u hora inválida" } };
  if (start.getTime() < Date.now() - 3600_000) return { errors: { date: "La cita no puede quedar en el pasado" } };
  if (![30, 60, 90, 120].includes(minutes)) return { errors: { duration: "Duración inválida" } };
  const end = new Date(start.getTime() + minutes * 60_000);
  const place = String(fd.get("place") ?? "").trim().slice(0, 200) || null;
  const notes = String(fd.get("notes") ?? "").trim().slice(0, 1000) || null;

  const { supabase, active, user } = await requirePanelAccess();
  const { data: lead } = await supabase.from("leads").select("id, stage, contacts(full_name)").eq("id", leadId)
    .maybeSingle<{ id: string; stage: string; contacts: { full_name: string | null } | null }>();
  if (!lead) return { errors: { form: "Lead no encontrado" } };

  const { data: appt, error } = await supabase.from("appointments")
    .insert({ org_id: active.org_id, lead_id: leadId, starts_at: start.toISOString(), ends_at: end.toISOString(), place, notes })
    .select("id").single();
  if (error) return { errors: { form: leadDbError(error) } };

  if (fd.get("moveStage") === "on" && ["nuevo", "contactado", "buscando"].includes(lead.stage)) {
    await supabase.from("leads").update({ stage: "cita" }).eq("id", leadId);
  }

  let warn: string | undefined;
  if (fd.get("google") === "on") {
    const token = await googleAccessToken(user.id);
    if (!token) warn = "La cita quedó guardada, pero no se pudo poner en Google Calendar: revisa Integraciones.";
    else {
      try {
        // Solo el primer nombre en Google: lo mínimo para que el asesor sepa con quién es.
        const first = lead.contacts?.full_name?.split(/\s+/)[0] ?? "cliente";
        const eventId = await createCalendarEvent(token, {
          summary: `Cita con ${first} (${active.org_name})`,
          description: `Ficha del lead: ${appUrl}/panel/leads/${leadId}`,
          location: place ?? undefined, start, end,
        });
        await supabase.from("appointments").update({ google_event_id: eventId, google_user_id: user.id }).eq("id", appt.id);
      } catch {
        warn = "La cita quedó guardada, pero Google Calendar la rechazó.";
      }
    }
  }
  refresh(leadId);
  return { ok: "Cita agendada", warn };
}

export async function setAppointmentStatus(leadId: string, apptId: string, status: string): Promise<{ error?: string }> {
  if (!isUuid(leadId) || !isUuid(apptId) || !["realizada", "no_asistio", "cancelada"].includes(status)) return { error: "Datos inválidos" };
  const { supabase } = await requirePanelAccess();
  const { data: a, error } = await supabase.from("appointments").update({ status }).eq("id", apptId)
    .select("google_event_id, google_user_id").maybeSingle();
  if (error || !a) return { error: error ? leadDbError(error) : "Cita no encontrada" };
  if (status === "cancelada" && a.google_event_id && a.google_user_id) {
    const token = await googleAccessToken(a.google_user_id as string);
    if (token) await deleteCalendarEvent(token, a.google_event_id as string).catch(() => {});
  }
  refresh(leadId);
  return {};
}

// ---------------------------------------------------------------------
// Mensajes
// ---------------------------------------------------------------------
async function queueAndSend(leadId: string, args: {
  channel: "whatsapp" | "email"; kind: string; subject?: string | null; body?: string | null;
  template?: string | null; language?: string | null; params?: string[];
}): Promise<FormState> {
  const { supabase, active, user } = await requirePanelAccess();
  const { data, error } = await supabase.rpc("queue_message", {
    p_lead: leadId, p_channel: args.channel, p_kind: args.kind, p_subject: args.subject ?? null,
    p_body: args.body ?? null, p_template: args.template ?? null, p_language: args.language ?? null,
  });
  if (error) return { errors: { form: messageDbError(error) } };
  const { data: me } = await supabase.from("users").select("full_name, email").eq("id", user.id).maybeSingle();
  const r = await dispatch(data as QueuedMessage, {
    templateParams: args.params, replyTo: (me?.email as string) ?? user.email ?? null,
    fromName: `${(me?.full_name as string) ?? "Asesor"} de ${active.org_name}`,
  });
  refresh(leadId);
  return r.ok ? { ok: "Enviado" } : { errors: { form: `No salió: ${r.error}` } };
}

export async function sendWhatsapp(leadId: string, _: FormState, fd: FormData): Promise<FormState> {
  if (!isUuid(leadId)) return { errors: { form: "Lead inválido" } };
  const template = String(fd.get("template") ?? "");
  if (template) {
    const [name, language] = template.split(":");
    const params = fd.getAll("param").map((p) => String(p).trim());
    if (params.some((p) => !p)) return { errors: { form: "Completa todas las variables de la plantilla" } };
    return queueAndSend(leadId, { channel: "whatsapp", kind: "servicio", template: name, language, params });
  }
  const body = String(fd.get("body") ?? "").trim();
  if (!body) return { errors: { body: "Escribe el mensaje" } };
  const kind = fd.get("commercial") === "on" ? "comercial" : "solicitada_por_titular";
  return queueAndSend(leadId, { channel: "whatsapp", kind, body: body.slice(0, 4000) });
}

export async function sendLeadEmail(leadId: string, _: FormState, fd: FormData): Promise<FormState> {
  if (!isUuid(leadId)) return { errors: { form: "Lead inválido" } };
  const subject = String(fd.get("subject") ?? "").trim().slice(0, 200);
  const body = String(fd.get("body") ?? "").trim().slice(0, 4000);
  if (!subject) return { errors: { subject: "Escribe el asunto" } };
  if (!body) return { errors: { body: "Escribe el mensaje" } };
  // Por defecto es comercial (Ley 2300). Solo es servicio si responde algo que el cliente pidió.
  const kind = fd.get("service") === "on" ? "servicio" : "comercial";
  return queueAndSend(leadId, { channel: "email", kind, subject, body });
}

export async function saveContactEmail(leadId: string, contactId: string, _: FormState, fd: FormData): Promise<FormState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  if (!isUuid(contactId) || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { errors: { email: "Correo inválido" } };
  const { supabase } = await requirePanelAccess();
  const { error } = await supabase.from("contacts").update({ email }).eq("id", contactId);
  if (error) return { errors: { form: leadDbError(error) } };
  refresh(leadId);
  return { ok: "Correo guardado" };
}
