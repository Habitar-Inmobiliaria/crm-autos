import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { integritySignature, isWritable, ivaText, safeEqual, verifyWompiEvent, wompiCheckoutUrl, type WompiEvent } from "./billing";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

describe("cobro: firma de integridad del checkout", () => {
  it("concatena referencia, centavos, moneda y secreto", async () => {
    expect(await integritySignature("C-000001-ab", 8900000, "COP", "test_integrity_x"))
      .toBe(sha("C-000001-ab8900000COPtest_integrity_x"));
  });
  it("arma la URL del checkout con la firma", () => {
    const url = new URL(wompiCheckoutUrl({ publicKey: "pub_test_1", reference: "R1", amountInCents: 100, signature: "abc", redirectUrl: "https://x.co/panel/facturacion" }));
    expect(url.origin).toBe("https://checkout.wompi.co");
    expect(url.searchParams.get("signature:integrity")).toBe("abc");
    expect(url.searchParams.get("amount-in-cents")).toBe("100");
  });
});

describe("cobro: avisos de Wompi", () => {
  const secret = "test_events_secret";
  const base = (): WompiEvent => ({
    event: "transaction.updated",
    data: { transaction: { id: "1234-1610641025-49201", status: "APPROVED", amount_in_cents: 4490000, reference: "C-000001-ab", currency: "COP" } },
    signature: { properties: ["transaction.id", "transaction.status", "transaction.amount_in_cents"] },
    timestamp: 1530291411,
  });
  const signed = () => {
    const e = base();
    e.signature!.checksum = sha("1234-1610641025-49201APPROVED4490000" + "1530291411" + secret);
    return e;
  };

  it("acepta un aviso bien firmado", async () => {
    expect(await verifyWompiEvent(signed(), secret)).toBe(true);
  });
  it("acepta la firma del encabezado X-Event-Checksum", async () => {
    const e = signed(); const c = e.signature!.checksum!; delete e.signature!.checksum;
    expect(await verifyWompiEvent(e, secret, c.toUpperCase())).toBe(true);
  });
  it("rechaza si cambian el monto", async () => {
    const e = signed(); e.data!.transaction!.amount_in_cents = 100;
    expect(await verifyWompiEvent(e, secret)).toBe(false);
  });
  it("rechaza con otro secreto, sin firma o sin propiedades", async () => {
    expect(await verifyWompiEvent(signed(), "otro")).toBe(false);
    expect(await verifyWompiEvent(base(), secret)).toBe(false);
    const e = signed(); e.signature!.properties = [];
    expect(await verifyWompiEvent(e, secret)).toBe(false);
  });
  it("rechaza si falta una propiedad firmada", async () => {
    const e = signed(); e.signature!.properties!.push("transaction.no_existe");
    expect(await verifyWompiEvent(e, secret)).toBe(false);
  });
});

describe("cobro: utilidades", () => {
  it("compara en tiempo constante", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "ab")).toBe(false);
  });
  it("solo lectura y suspendida bloquean la escritura", () => {
    expect(isWritable("en_gracia")).toBe(true);
    expect(isWritable("solo_lectura")).toBe(false);
    expect(isWritable("suspendida")).toBe(false);
  });
  it("muestra el IVA de forma explícita", () => {
    expect(ivaText({ iva_rate: 0, prices_include_iva: true, iva_label: "Excluido de IVA" })).toBe("Excluido de IVA");
    expect(ivaText({ iva_rate: 0.19, prices_include_iva: true, iva_label: "" })).toBe("IVA del 19 % incluido");
    expect(ivaText({ iva_rate: 0.19, prices_include_iva: false, iva_label: "" })).toBe("Más IVA del 19 %");
  });
});
