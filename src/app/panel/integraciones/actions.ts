"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { canManageTeam, requirePanelAccess } from "@/lib/gate";
import { revokeToken } from "@/lib/integrations/google";
import { deleteGoogleConnection, loadGoogleRefreshToken, saveWhatsappAccount, whatsappCreds } from "@/lib/integrations/store";
import { fetchTemplates } from "@/lib/integrations/whatsapp-cloud";
import { createAdminClient } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";

export type FormState = { errors?: Record<string, string>; ok?: string };

export async function disconnectGoogle(): Promise<FormState> {
  const { user } = await requirePanelAccess();
  const token = await loadGoogleRefreshToken(user.id).catch(() => null);
  if (token) await revokeToken(token);       // también lo revoca en Google, no solo aquí
  await deleteGoogleConnection(user.id);
  revalidatePath("/panel/integraciones");
  return { ok: "Google desconectado y acceso revocado" };
}

const waSchema = z.object({
  phoneNumberId: z.string().trim().regex(/^\d{6,20}$/, "Solo números (Phone number ID de Meta)"),
  wabaId: z.string().trim().regex(/^\d{6,20}$/, "Solo números (WhatsApp Business Account ID)"),
  displayPhone: z.string().trim().regex(/^\+[1-9][0-9 ]{7,18}$/, "Formato +57 300 000 0000"),
  token: z.string().trim().min(20, "Pega el token del usuario del sistema").max(1000),
  autoReply: z.literal("on").optional(),
});

export async function connectWhatsapp(_: FormState, formData: FormData): Promise<FormState> {
  const { active, user } = await requirePanelAccess();
  if (!canManageTeam(active.role)) return { errors: { form: "Solo el dueño o un administrador puede conectar WhatsApp" } };
  const parsed = waSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message;
    return { errors };
  }
  const d = parsed.data;
  try {
    // Probar el token antes de guardarlo: si no lee las plantillas, no sirve.
    await fetchTemplates(d.token, d.wabaId, serverEnv.whatsappGraphVersion);
    await saveWhatsappAccount(active.org_id, user.id, {
      phoneNumberId: d.phoneNumberId, wabaId: d.wabaId, displayPhone: d.displayPhone, token: d.token, autoReply: d.autoReply === "on",
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (/duplicate key/.test(msg)) return { errors: { form: "Ese número ya está conectado a otra empresa" } };
    return { errors: { form: `Meta rechazó los datos: ${msg.slice(0, 200)}` } };
  }
  await syncTemplatesFor(active.org_id);
  revalidatePath("/panel/integraciones");
  return { ok: "WhatsApp conectado" };
}

export async function disconnectWhatsapp(): Promise<FormState> {
  const { active } = await requirePanelAccess();
  if (!canManageTeam(active.role)) return { errors: { form: "Sin permiso" } };
  // Se desactiva y se borra el token; el historial de mensajes se conserva.
  await createAdminClient().from("whatsapp_accounts")
    .update({ disabled_at: new Date().toISOString(), access_token_enc: "revocado" }).eq("org_id", active.org_id);
  revalidatePath("/panel/integraciones");
  return { ok: "WhatsApp desconectado. Borra también el token en Meta (Usuarios del sistema)." };
}

async function syncTemplatesFor(orgId: string) {
  const creds = await whatsappCreds(orgId);
  if (!creds) throw new Error("WhatsApp no está conectado");
  const list = await fetchTemplates(creds.token, creds.wabaId, creds.version);
  const admin = createAdminClient();
  await admin.from("whatsapp_templates").delete().eq("org_id", orgId);
  if (list.length) {
    const { error } = await admin.from("whatsapp_templates").insert(list.map((t) => ({
      org_id: orgId, name: t.name, language: t.language, category: t.category, body: t.body || "(sin cuerpo)",
      param_count: t.paramCount, status: t.status,
    })));
    if (error) throw error;
  }
  return list.length;
}

export async function syncTemplates(): Promise<FormState> {
  const { active } = await requirePanelAccess();
  if (active.role === "solo_lectura") return { errors: { form: "Sin permiso" } };
  try {
    const n = await syncTemplatesFor(active.org_id);
    revalidatePath("/panel/integraciones");
    return { ok: `${n} plantillas sincronizadas` };
  } catch (e) {
    return { errors: { form: e instanceof Error ? e.message.slice(0, 200) : "Error" } };
  }
}
