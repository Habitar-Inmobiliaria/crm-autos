import { NextResponse, type NextRequest } from "next/server";
import { appUrl } from "@/config/brand";
import { serverEnv } from "@/lib/env";
import { hmacSha256Hex, timingSafeEqual } from "@/lib/integrations/crypto";
import { sendPrivacyPrompt } from "@/lib/integrations/store";
import { CONSENT_BUTTONS, isOptOut, parseWebhook } from "@/lib/integrations/whatsapp-cloud";
import { createAdminClient } from "@/lib/supabase/admin";

/** Verificación que hace Meta al registrar el webhook. */
export function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const token = p.get("hub.verify_token") ?? "";
  if (p.get("hub.mode") === "subscribe" && serverEnv.whatsappVerifyToken && timingSafeEqual(token, serverEnv.whatsappVerifyToken)) {
    return new NextResponse(p.get("hub.challenge") ?? "", { status: 200 });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

/**
 * Mensajes y estados. Solo se acepta lo firmado por Meta con el secreto de la app
 * (X-Hub-Signature-256). Responde 200 rápido; Meta reintenta si no, y la base
 * descarta duplicados por wamid.
 */
export async function POST(request: NextRequest) {
  if (!serverEnv.whatsappAppSecret) return new NextResponse("No configurado", { status: 503 });
  const raw = await request.text();
  const sig = request.headers.get("x-hub-signature-256") ?? "";
  const expected = `sha256=${await hmacSha256Hex(serverEnv.whatsappAppSecret, raw)}`;
  if (!timingSafeEqual(sig, expected)) return new NextResponse("Firma inválida", { status: 401 });

  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return new NextResponse("JSON inválido", { status: 400 }); }
  const { inbound, statuses } = parseWebhook(payload);
  const admin = createAdminClient();

  for (const s of statuses) {
    await admin.rpc("update_message_status", { p_provider_id: s.wamid, p_status: s.status, p_error: s.error });
  }

  for (const m of inbound) {
    const { data, error } = await admin.rpc("record_inbound_whatsapp", {
      p_phone_number_id: m.phoneNumberId, p_from: m.from, p_name: m.name, p_wamid: m.wamid, p_body: m.text, p_at: m.at.toISOString(),
    });
    if (error) { console.error("whatsapp inbound", error.message); continue; }
    const r = data as { ok: boolean; duplicate?: boolean; org_id?: string; contact_id?: string; send_privacy_prompt?: boolean };
    if (!r.ok || r.duplicate || !r.contact_id || !r.org_id) continue;

    const button = CONSENT_BUTTONS.find((b) => b.id === m.buttonId);
    if (button && button.purposes.length > 0) {
      const { error: e } = await admin.rpc("record_whatsapp_consent", {
        p_contact: r.contact_id, p_purposes: button.purposes, p_wamid: m.wamid, p_button: button.title,
      });
      if (e) console.error("whatsapp consent", e.message);
    } else if (m.buttonId === "consent_no" || isOptOut(m.text)) {
      await admin.rpc("whatsapp_opt_out", { p_contact: r.contact_id, p_text: m.text });
    } else if (r.send_privacy_prompt) {
      const { data: org } = await admin.from("organizations").select("display_name").eq("id", r.org_id).maybeSingle();
      await sendPrivacyPrompt(r.org_id, r.contact_id, m.from, (org?.display_name as string) ?? "nosotros",
        `${appUrl}/legal/aviso_privacidad`, CONSENT_BUTTONS);
    }
  }
  return NextResponse.json({ ok: true });
}
