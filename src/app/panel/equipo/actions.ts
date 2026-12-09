"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { appUrl, brand } from "@/config/brand";
import { requirePanelAccess } from "@/lib/gate";
import { sendEmail } from "@/lib/email";

const schema = z.object({
  email: z.email("Correo inválido").transform((v) => v.trim().toLowerCase()),
  role: z.enum(["admin", "asesor", "solo_lectura"]),
});

export type InviteState = { error?: string; link?: string; email?: string; emailed?: boolean };

export async function createInvitation(_: InviteState, formData: FormData): Promise<InviteState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { supabase, active } = await requirePanelAccess();
  const { data: token, error } = await supabase.rpc("create_invitation", {
    p_org: active.org_id, p_email: parsed.data.email, p_role: parsed.data.role,
  });
  if (error) return { error: error.message };

  // El token en claro solo existe en esta respuesta; la base guarda su hash.
  const link = `${appUrl}/invitacion/${token}`;
  const emailed = await sendEmail(
    parsed.data.email,
    `${active.org_name} te invitó a ${brand.name}`,
    `Hola. ${active.org_name} te invitó a su equipo en ${brand.name}.\n\nEntra aquí (vence en 72 horas, sirve una sola vez):\n${link}\n\nSi no esperabas este correo, ignóralo.`,
  );
  revalidatePath("/panel/equipo");
  return { link, email: parsed.data.email, emailed };
}

export async function revokeInvitation(formData: FormData) {
  const { supabase } = await requirePanelAccess();
  await supabase.rpc("revoke_invitation", { p_invitation: String(formData.get("id")) });
  revalidatePath("/panel/equipo");
}
