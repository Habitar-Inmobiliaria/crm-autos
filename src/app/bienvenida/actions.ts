"use server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { mobileCoSchema, slugSchema } from "@/lib/validation";
import { ACTIVE_ORG_COOKIE } from "@/lib/gate";

const schema = z.object({
  fullName: z.string().trim().min(3, "Escribe tu nombre completo"),
  phone: mobileCoSchema,
  kind: z.enum(["compraventa", "comisionista", "concesionario_usados"]),
  displayName: z.string().trim().min(2, "Escribe el nombre de tu negocio").max(80),
  slug: slugSchema,
});

export type OnboardingState = { errors?: Partial<Record<keyof z.infer<typeof schema> | "form", string>> };

export async function createOrganization(_: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const errors: OnboardingState["errors"] = {};
    for (const issue of parsed.error.issues) errors[issue.path[0] as keyof typeof errors] ??= issue.message;
    return { errors };
  }
  const v = parsed.data;
  const supabase = await createClient();
  const { data: orgId, error } = await supabase.rpc("create_organization", {
    p_kind: v.kind, p_display_name: v.displayName, p_slug: v.slug, p_full_name: v.fullName, p_phone: v.phone,
  });
  if (error) {
    if (error.code === "23505") return { errors: { slug: "Ese subdominio ya está en uso" } };
    return { errors: { form: error.message } };
  }
  (await cookies()).set(ACTIVE_ORG_COOKIE, orgId as string, { httpOnly: true, sameSite: "lax", secure: true, path: "/" });
  // Siguiente puerta: MFA obligatorio para el dueño.
  redirect("/seguridad/mfa");
}
