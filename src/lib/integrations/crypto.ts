/**
 * Cifrado de credenciales (refresh token de Google, token de WhatsApp) con
 * AES-256-GCM de Web Crypto. Formato: "v1.<iv base64url>.<cifrado base64url>".
 * La llave (32 bytes en base64) vive SOLO en el secreto INTEGRATIONS_ENC_KEY
 * del Worker: si se filtra la base, los tokens no sirven sin ella.
 * Para rotar: agregar "v2" con otra llave y recifrar al usar.
 */
const enc = new TextEncoder();
const dec = new TextDecoder();

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => {
  const p = s.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(p + "=".repeat((4 - (p.length % 4)) % 4)), (c) => c.charCodeAt(0));
};

async function importKey(keyB64: string) {
  const raw = Uint8Array.from(atob(keyB64), (c) => c.charCodeAt(0));
  if (raw.length !== 32) throw new Error("INTEGRATIONS_ENC_KEY debe tener 32 bytes en base64");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptSecret(plain: string, keyB64: string, aad: string): Promise<string> {
  const key = await importKey(keyB64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, key, enc.encode(plain)));
  return `v1.${b64u(iv)}.${b64u(ct)}`;
}

/** `aad` ata el cifrado a su dueño (p. ej. "google:<user_id>"): no se puede copiar el token a otra fila. */
export async function decryptSecret(token: string, keyB64: string, aad: string): Promise<string> {
  const [v, iv, ct] = token.split(".");
  if (v !== "v1" || !iv || !ct) throw new Error("Formato de secreto desconocido");
  const key = await importKey(keyB64);
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64u(iv), additionalData: enc.encode(aad) }, key, unb64u(ct));
  return dec.decode(pt);
}

export function randomToken(bytes = 32) {
  return b64u(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256b64u(s: string) {
  return b64u(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));
}

export function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function hmacSha256Hex(secret: string, body: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  return [...sig].map((x) => x.toString(16).padStart(2, "0")).join("");
}
