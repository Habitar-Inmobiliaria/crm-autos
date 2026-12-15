import "server-only";
import { serverEnv } from "@/lib/env";

/**
 * Adaptador de correo (RNF-08: proveedores detrás de adaptadores).
 * Con RESEND_API_KEY envía por Resend; sin ella no envía y devuelve false,
 * y la interfaz ofrece copiar el enlace o compartirlo por WhatsApp.
 */
export async function sendEmail(to: string, subject: string, text: string): Promise<boolean> {
  const r = await sendEmailDetailed({ to, subject, text });
  return r.ok;
}

export const emailConfigured = () => !!(serverEnv.resendApiKey && serverEnv.emailFrom);

/**
 * Envío con remitente visible y respuesta al asesor. El correo sale del dominio
 * de la plataforma (SPF/DKIM verificados en Resend) y las respuestas del cliente
 * llegan al buzón del asesor (Reply-To): no se lee el buzón de nadie, así que no
 * hacen falta permisos restringidos de Gmail.
 */
export async function sendEmailDetailed(m: { to: string; subject: string; text: string; fromName?: string; replyTo?: string | null })
  : Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!emailConfigured()) return { ok: false, error: "El correo de la plataforma no está configurado" };
  const address = serverEnv.emailFrom.match(/<([^>]+)>/)?.[1] ?? serverEnv.emailFrom;
  const from = m.fromName ? `${m.fromName.replace(/[<>"\r\n]/g, "").slice(0, 70)} <${address}>` : serverEnv.emailFrom;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${serverEnv.resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: m.to, subject: m.subject, text: m.text, ...(m.replyTo ? { reply_to: m.replyTo } : {}) }),
  });
  const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok || !json.id) return { ok: false, error: json.message ?? `Resend HTTP ${res.status}` };
  return { ok: true, id: json.id };
}
