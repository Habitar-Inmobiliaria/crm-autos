import "server-only";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/gate";

/**
 * Puerta del backoffice (H-25). Además de esto, /staff va detrás de
 * Cloudflare Access en producción. La base exige MFA para todo lo de staff.
 */
export async function requireStaff() {
  const { supabase, user } = await requireUser("/staff");
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.currentLevel !== "aal2") redirect("/seguridad/mfa?next=/staff");
  const { data: isStaff } = await supabase.rpc("is_staff");
  if (!isStaff) notFound();
  return { supabase, user };
}
