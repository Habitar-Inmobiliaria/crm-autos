import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { appUrl } from "@/config/brand";
import { requireUser } from "@/lib/gate";
import { timingSafeEqual } from "@/lib/integrations/crypto";
import { emailFromIdToken, exchangeCode, GOOGLE_SCOPES, revokeToken } from "@/lib/integrations/google";
import { saveGoogleConnection } from "@/lib/integrations/store";

const back = (r: string) => NextResponse.redirect(`${appUrl}/panel/integraciones?google=${r}`);

export async function GET(request: NextRequest) {
  const { user } = await requireUser("/panel/integraciones");
  const jar = await cookies();
  const [state, verifier] = (jar.get("g_oauth")?.value ?? "").split(".");
  jar.delete({ name: "g_oauth", path: "/api/google" });

  const p = request.nextUrl.searchParams;
  if (p.get("error")) return back("cancelado");
  const code = p.get("code");
  if (!code || !state || !verifier || !timingSafeEqual(p.get("state") ?? "", state)) return back("estado_invalido");

  let tokens;
  try { tokens = await exchangeCode(code, verifier); } catch { return back("error"); }
  const granted = tokens.scope.split(" ");
  const calendarScope = GOOGLE_SCOPES[2];
  // Google permite desmarcar permisos: sin el de calendario no sirve la conexión.
  if (!granted.includes(calendarScope)) {
    if (tokens.refresh_token) await revokeToken(tokens.refresh_token);
    return back("sin_permiso_calendario");
  }
  const email = emailFromIdToken(tokens.id_token);
  if (!tokens.refresh_token || !email) return back("error");
  await saveGoogleConnection(user.id, email, granted, tokens.refresh_token);
  return back("ok");
}
