import { describe, expect, it } from "vitest";
import { countParams, isOptOut, parseWebhook } from "./whatsapp-cloud";

const payload = {
  object: "whatsapp_business_account",
  entry: [{ id: "WABA", changes: [{ field: "messages", value: {
    messaging_product: "whatsapp",
    metadata: { display_phone_number: "573000000000", phone_number_id: "1111" },
    contacts: [{ profile: { name: "Pedro" }, wa_id: "573005556677" }],
    messages: [
      { from: "573005556677", id: "wamid.A", timestamp: "1765800000", type: "text", text: { body: "Hola" } },
      { from: "573005556677", id: "wamid.B", timestamp: "1765800001", type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "consent_all", title: "Sí, autorizo todo" } } },
      { from: "573005556677", id: "wamid.C", timestamp: "1765800002", type: "image", image: { id: "x" } },
    ],
    statuses: [
      { id: "wamid.OUT", status: "delivered", timestamp: "1765800003", recipient_id: "573005556677" },
      { id: "wamid.OUT2", status: "failed", timestamp: "1765800004", errors: [{ code: 131047, title: "Re-engagement message" }] },
    ],
  } }] }],
};

describe("webhook de WhatsApp", () => {
  it("extrae mensajes, botones y estados", () => {
    const { inbound, statuses } = parseWebhook(payload);
    expect(inbound).toHaveLength(3);
    expect(inbound[0]).toMatchObject({ phoneNumberId: "1111", from: "+573005556677", name: "Pedro", text: "Hola", buttonId: null });
    expect(inbound[1].buttonId).toBe("consent_all");
    expect(inbound[2].text).toMatch(/image/);
    expect(statuses).toEqual([
      { wamid: "wamid.OUT", status: "entregado", error: null },
      { wamid: "wamid.OUT2", status: "fallido", error: "131047 Re-engagement message" },
    ]);
  });
  it("ignora basura sin romperse", () => {
    expect(parseWebhook(null)).toEqual({ inbound: [], statuses: [] });
    expect(parseWebhook({ entry: [{ changes: [{ field: "account_update", value: {} }] }] })).toEqual({ inbound: [], statuses: [] });
  });
  it("reconoce la baja", () => {
    expect(isOptOut("BAJA")).toBe(true);
    expect(isOptOut(" stop! ")).toBe(true);
    expect(isOptOut("no más")).toBe(true);
    expect(isOptOut("¿Está de baja el precio?")).toBe(false);
  });
  it("cuenta parámetros de plantillas", () => {
    expect(countParams("Hola {{1}}, tu cita es el {{2}}. {{1}}")).toBe(2);
    expect(countParams("Sin variables")).toBe(0);
  });
});
