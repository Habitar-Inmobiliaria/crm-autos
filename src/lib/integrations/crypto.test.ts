import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, hmacSha256Hex, timingSafeEqual } from "./crypto";

const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));

describe("cifrado de credenciales", () => {
  it("cifra y descifra con el mismo dueño", async () => {
    const c = await encryptSecret("1//refresh-token", key, "google:u1");
    expect(c.startsWith("v1.")).toBe(true);
    expect(c).not.toContain("refresh");
    expect(await decryptSecret(c, key, "google:u1")).toBe("1//refresh-token");
  });
  it("no descifra si se copia a otro dueño", async () => {
    const c = await encryptSecret("secreto", key, "google:u1");
    await expect(decryptSecret(c, key, "google:u2")).rejects.toThrow();
  });
  it("rechaza llaves de largo incorrecto", async () => {
    await expect(encryptSecret("x", btoa("corta"), "a")).rejects.toThrow(/32 bytes/);
  });
});

describe("firma del webhook", () => {
  it("calcula HMAC-SHA256 en hex y compara en tiempo constante", async () => {
    const sig = await hmacSha256Hex("app-secret", '{"a":1}');
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
    expect(timingSafeEqual(sig, await hmacSha256Hex("app-secret", '{"a":1}'))).toBe(true);
    expect(timingSafeEqual(sig, await hmacSha256Hex("otro", '{"a":1}'))).toBe(false);
  });
});
