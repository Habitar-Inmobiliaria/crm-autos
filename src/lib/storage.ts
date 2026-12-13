import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";

/** Bucket R2 privado (binding FILES en wrangler.jsonc). */
export async function filesBucket(): Promise<R2Bucket> {
  const { env } = await getCloudflareContext({ async: true });
  if (!env.FILES) throw new Error("Falta el binding FILES de R2");
  return env.FILES;
}

export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
