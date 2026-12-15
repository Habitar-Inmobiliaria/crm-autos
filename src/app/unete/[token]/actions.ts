"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ALLY_INVITE_COOKIE, ALLY_TOKEN } from "@/lib/allies";

/** Guarda el enlace mientras la persona crea su cuenta y su negocio. */
export async function continueWithInvite(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  if (!ALLY_TOKEN.test(token)) redirect("/ingresar");
  (await cookies()).set(ALLY_INVITE_COOKIE, token, {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 14 * 24 * 3600,
  });
  redirect(`/ingresar?next=${encodeURIComponent("/panel/aliados")}`);
}
