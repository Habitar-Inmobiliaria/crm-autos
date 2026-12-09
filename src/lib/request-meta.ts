import "server-only";
import { headers } from "next/headers";

/**
 * IP y navegador del cliente para la evidencia legal. En Cloudflare,
 * CF-Connecting-IP la pone el borde y el navegador no la puede falsificar
 * (siempre que el origen solo acepte tráfico de Cloudflare).
 */
export async function clientMeta() {
  const h = await headers();
  const ip =
    h.get("cf-connecting-ip") ??
    h.get("x-real-ip") ??
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    null;
  return { ip, userAgent: h.get("user-agent") ?? "" };
}
