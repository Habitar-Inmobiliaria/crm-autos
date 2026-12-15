import "server-only";
import { brand } from "@/config/brand";
import { sendEmailDetailed } from "@/lib/email";
import { serverEnv } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptSecret, encryptSecret } from "./crypto";
import { deleteCalendarEvent, GoogleError, refreshAccessToken } from "./google";
import { sendButtons, sendTemplate, sendText, type WaCreds } from "./whatsapp-cloud";

/**
 * Único lugar que toca credenciales: usa la llave de servicio (las tablas de
 * credenciales no tienen permisos para usuarios) y descifra en memoria.
 */
const gAad = (userId: string) => `google:${userId}`;
const waAad = (orgId: string) => `whatsapp:${orgId}`;

export async function saveGoogleConnection(userId: string, email: string, scopes: string[], refreshToken: string) {
  const enc = await encryptSecret(refreshToken, serverEnv.integrationsKey(), gAad(userId));
  const { error } = await createAdminClient().from("google_connections").upsert({
    user_id: userId, google_email: email, scopes, refresh_token_enc: enc, connected_at: new Date().toISOString(), last_error: null,
  });
  if (error) throw error;
}

export async function loadGoogleRefreshToken(userId: string): Promise<string | null> {
  const { data } = await createAdminClient().from("google_connections").select("refresh_token_enc").eq("user_id", userId).maybeSingle();
  return data ? decryptSecret(data.refresh_token_enc as string, serverEnv.integrationsKey(), gAad(userId)) : null;
}

export async function deleteGoogleConnection(userId: string) {
  await createAdminClient().from("google_connections").delete().eq("user_id", userId);
}

/** Access token fresco o null si el usuario no conectó (o revocó) Google. */
export async function googleAccessToken(userId: string): Promise<string | null> {
  const refresh = await loadGoogleRefreshToken(userId);
  if (!refresh) return null;
  const admin = createAdminClient();
  try {
    const t = await refreshAccessToken(refresh);
    await admin.from("google_connections").update({ last_used_at: new Date().toISOString(), last_error: null }).eq("user_id", userId);
    return t.access_token;
  } catch (e) {
    const msg = e instanceof GoogleError && e.needsReconnect ? "Google retiró el acceso: vuelve a conectar" : "Google no respondió";
    await admin.from("google_connections").update({ last_error: msg }).eq("user_id", userId);
    return null;
  }
}

export async function saveWhatsappAccount(orgId: string, userId: string, a: { phoneNumberId: string; wabaId: string; displayPhone: string; token: string; autoReply: boolean }) {
  const enc = await encryptSecret(a.token, serverEnv.integrationsKey(), waAad(orgId));
  const { error } = await createAdminClient().from("whatsapp_accounts").upsert({
    org_id: orgId, phone_number_id: a.phoneNumberId, waba_id: a.wabaId, display_phone: a.displayPhone,
    access_token_enc: enc, auto_reply: a.autoReply, connected_by: userId, updated_at: new Date().toISOString(), disabled_at: null,
  });
  if (error) throw error;
}

export async function whatsappCreds(orgId: string): Promise<(WaCreds & { wabaId: string }) | null> {
  const { data } = await createAdminClient().from("whatsapp_accounts")
    .select("phone_number_id, waba_id, access_token_enc").eq("org_id", orgId).is("disabled_at", null).maybeSingle();
  if (!data) return null;
  const token = await decryptSecret(data.access_token_enc as string, serverEnv.integrationsKey(), waAad(orgId));
  return { phoneNumberId: data.phone_number_id as string, wabaId: data.waba_id as string, token, version: serverEnv.whatsappGraphVersion };
}

export type QueuedMessage = {
  id: string; org_id: string; channel: "whatsapp" | "email"; template_code: string | null;
  to_address: string; subject: string | null; body: string;
};

/** Envía una fila que la base ya aprobó (app.queue_message) y registra el resultado. */
export async function dispatch(m: QueuedMessage, opts: { templateParams?: string[]; fromName?: string; replyTo?: string | null } = {})
  : Promise<{ ok: boolean; error?: string }> {
  const admin = createAdminClient();
  let providerId: string | null = null;
  let error: string | null = null;
  try {
    if (m.channel === "whatsapp") {
      const creds = await whatsappCreds(m.org_id);
      if (!creds) throw new Error("WhatsApp no está conectado");
      if (m.template_code) {
        const [name, lang] = m.template_code.split(":");
        providerId = await sendTemplate(creds, m.to_address, name, lang, opts.templateParams ?? []);
      } else {
        providerId = await sendText(creds, m.to_address, m.body);
      }
    } else {
      const r = await sendEmailDetailed({
        to: m.to_address, subject: m.subject ?? "", text: m.body,
        fromName: opts.fromName ? `${opts.fromName} vía ${brand.name}` : undefined, replyTo: opts.replyTo,
      });
      if (!r.ok) throw new Error(r.error);
      providerId = r.id;
    }
  } catch (e) {
    error = e instanceof Error ? e.message : "Error desconocido";
  }
  await admin.rpc("mark_message", { p_id: m.id, p_status: error ? "fallido" : "enviado", p_provider_id: providerId, p_error: error });
  return error ? { ok: false, error } : { ok: true };
}

/** Aviso de privacidad con botones al primer mensaje de alguien sin autorización. */
export async function sendPrivacyPrompt(orgId: string, contactId: string, to: string, orgName: string, policyUrl: string, buttons: readonly { id: string; title: string }[]) {
  const text =
    `Hola, gracias por escribir a ${orgName}. Para atenderte tratamos tu nombre, celular y lo que nos cuentes, ` +
    `según nuestro aviso de privacidad: ${policyUrl}\n\n` +
    `• "Sí, autorizo todo": te atendemos y podemos enviarte ofertas de carros (máximo una vez por semana).\n` +
    `• "Solo esta consulta": solo te respondemos sobre lo que preguntas.\n` +
    `Puedes escribir BAJA en cualquier momento para dejar de recibir ofertas.`;
  const admin = createAdminClient();
  const { data: id } = await admin.rpc("log_system_whatsapp", { p_contact: contactId, p_code: "aviso_privacidad", p_body: text });
  if (!id) return;
  let providerId: string | null = null;
  let error: string | null = null;
  try {
    const creds = await whatsappCreds(orgId);
    if (!creds) throw new Error("WhatsApp no está conectado");
    providerId = await sendButtons(creds, to, text, buttons);
  } catch (e) { error = e instanceof Error ? e.message : "Error"; }
  await admin.rpc("mark_message", { p_id: id, p_status: error ? "fallido" : "enviado", p_provider_id: providerId, p_error: error });
}

/**
 * Antes de suprimir a un titular: borra los eventos que la plataforma creó en
 * calendarios de Google (el nombre del cliente está en el título).
 */
export async function deleteGoogleEventsForContact(contactId: string) {
  const admin = createAdminClient();
  const { data: leads } = await admin.from("leads").select("id").eq("contact_id", contactId);
  const ids = (leads ?? []).map((l) => l.id as string);
  if (!ids.length) return;
  const { data: appts } = await admin.from("appointments").select("id, google_event_id, google_user_id")
    .in("lead_id", ids).not("google_event_id", "is", null);
  for (const a of appts ?? []) {
    const token = await googleAccessToken(a.google_user_id as string);
    if (token) await deleteCalendarEvent(token, a.google_event_id as string).catch(() => {});
  }
}
