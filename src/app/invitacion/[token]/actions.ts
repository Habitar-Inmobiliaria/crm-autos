"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ACTIVE_ORG_COOKIE } from "@/lib/gate";

export async function acceptInvitation(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const supabase = await createClient();
  const { data: orgId, error } = await supabase.rpc("accept_invitation", { p_token: token });
  if (error) redirect(`/invitacion/${encodeURIComponent(token)}?error=${encodeURIComponent(error.message)}`);
  (await cookies()).set(ACTIVE_ORG_COOKIE, orgId as string, { httpOnly: true, sameSite: "lax", secure: true, path: "/" });
  redirect("/panel");
}
