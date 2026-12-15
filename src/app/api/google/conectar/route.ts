import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { appUrl } from "@/config/brand";
import { requireUser } from "@/lib/gate";
import { randomToken, sha256b64u } from "@/lib/integrations/crypto";
import { googleAuthUrl, googleConfigured } from "@/lib/integrations/google";

/** Inicia el OAuth de Google (PKCE + state en cookie httpOnly de 10 minutos). */
export async function GET() {
  await requireUser("/panel/integraciones");
  if (!googleConfigured()) return NextResponse.redirect(`${appUrl}/panel/integraciones?google=no_configurado`);
  const state = randomToken(24);
  const verifier = randomToken(48);
  (await cookies()).set("g_oauth", `${state}.${verifier}`, {
    httpOnly: true, secure: appUrl.startsWith("https"), sameSite: "lax", path: "/api/google", maxAge: 600,
  });
  return NextResponse.redirect(googleAuthUrl(state, await sha256b64u(verifier)));
}
