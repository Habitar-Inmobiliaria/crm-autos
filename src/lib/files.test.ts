import { describe, expect, it } from "vitest";
import { sniffMime, storageKey, validateUpload } from "./files";

const bytes = (...xs: (number | string)[]) =>
  new Uint8Array(xs.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [x])));

const jpeg = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0);
const webp = bytes("RIFF", 0, 0, 0, 0, "WEBP", "VP8 ");
const pdf = bytes("%PDF-1.7\n");
const html = bytes("<html><script>alert(1)</script>");

describe("firma de archivos", () => {
  it("reconoce por contenido, no por nombre", () => {
    expect(sniffMime(jpeg)).toBe("image/jpeg");
    expect(sniffMime(webp)).toBe("image/webp");
    expect(sniffMime(pdf)).toBe("application/pdf");
    expect(sniffMime(html)).toBeNull();
  });
});

describe("validación por propósito", () => {
  it("acepta fotos y mandatos válidos", () => {
    expect(validateUpload("foto", webp)).toMatchObject({ ok: true, mime: "image/webp" });
    expect(validateUpload("mandato", pdf)).toMatchObject({ ok: true, mime: "application/pdf" });
  });
  it("rechaza HTML disfrazado, PDF como foto y propósitos desconocidos", () => {
    expect(validateUpload("foto", html).ok).toBe(false);
    expect(validateUpload("foto", pdf).ok).toBe(false);
    expect(validateUpload("consulta_runt", pdf).ok).toBe(false);
    expect(validateUpload("identidad", pdf).ok).toBe(true);
    expect(validateUpload("rut", html).ok).toBe(false);
    expect(validateUpload("foto", new Uint8Array()).ok).toBe(false);
  });
  it("rechaza archivos muy pesados", () => {
    const big = new Uint8Array(4 * 1024 * 1024); big.set(jpeg);
    expect(validateUpload("foto", big).ok).toBe(false);
  });
});

it("la llave no contiene datos del vehículo", () => {
  expect(storageKey("org1", "foto", "id1", "image/webp")).toBe("org/org1/foto/id1.webp");
});
