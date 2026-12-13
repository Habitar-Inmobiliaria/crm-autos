"use server";
import { createPublicClient } from "@/lib/supabase/public";

/** Cuenta la apertura desde el navegador (la vista previa de WhatsApp no ejecuta JS). */
export async function registerOpen(code: string) {
  if (!/^[2-9a-z]{8}$/i.test(code)) return;
  await createPublicClient().rpc("register_share_click", { p_code: code });
}
