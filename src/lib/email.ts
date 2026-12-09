import "server-only";
import { serverEnv } from "@/lib/env";

/**
 * Adaptador de correo (RNF-08: proveedores detrás de adaptadores).
 * Con RESEND_API_KEY envía por Resend; sin ella no envía y devuelve false,
 * y la interfaz ofrece copiar el enlace o compartirlo por WhatsApp.
 */
export async function sendEmail(to: string, subject: string, text: string): Promise<boolean> {
  if (!serverEnv.resendApiKey || !serverEnv.emailFrom) return false;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${serverEnv.resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: serverEnv.emailFrom, to, subject, text }),
  });
  return res.ok;
}
