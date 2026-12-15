import { describe, expect, it } from "vitest";
import { newLeadSchema, parseVehicleRef, privacyNotice, wantsSchema, wantsSummary } from "./leads";

describe("referencia del carro en el mensaje", () => {
  it("encuentra el código de un enlace compartido", () => {
    expect(parseVehicleRef("Hola, me interesa el Mazda 3 que vi en https://app.x.co/v/ab2c3d4e")).toEqual({ shareCode: "ab2c3d4e" });
  });
  it("encuentra la ficha directa", () => {
    const id = "0a000000-0000-0000-0000-0000000000a1";
    expect(parseVehicleRef(`vi en https://x.co/vehiculo/${id}`)).toEqual({ vehicleId: id });
  });
  it("no inventa nada si no hay enlace", () => {
    expect(parseVehicleRef("Hola, ¿tienen camionetas?")).toEqual({});
    expect(parseVehicleRef("https://x.co/v/abc")).toEqual({});
  });
});

describe("nuevo lead", () => {
  it("normaliza el celular y deja opcionales vacíos", () => {
    const r = newLeadSchema.parse({ phone: "300 111 2233", source: "whatsapp", fullName: " ", vehicleId: "" });
    expect(r.phone).toBe("+573001112233");
    expect(r.fullName).toBeUndefined();
    expect(r.vehicleId).toBeUndefined();
  });
  it("exige canal válido", () => {
    expect(newLeadSchema.safeParse({ phone: "3001112233", source: "telepatia" }).success).toBe(false);
  });
});

describe("criterios de búsqueda", () => {
  it("quita vacíos y resume", () => {
    const w = wantsSchema.parse({ tipo: "camioneta", marca: "", anio_min: "2018", precio_max: "90000000", ciudad: "63001" });
    expect(w).toEqual({ tipo: "camioneta", anio_min: 2018, precio_max: 90000000, ciudad: "63001" });
    expect(wantsSummary(w)).toBe("Camioneta · 2018 en adelante · hasta $90.000.000 · Armenia");
  });
  it("rechaza tipos y ciudades fuera de lista", () => {
    expect(wantsSchema.safeParse({ tipo: "nave" }).success).toBe(false);
    expect(wantsSchema.safeParse({ ciudad: "Armenia" }).success).toBe(false);
  });
});

describe("aviso de privacidad", () => {
  it("nombra responsable, finalidades, derechos y política", () => {
    const t = privacyNotice({ orgName: "Autos A", policyUrl: "https://x.co/legal/aviso_privacidad", purposes: ["gestion_venta", "compartir_con_financiera"] });
    expect(t).toContain("Autos A será responsable");
    expect(t).toContain("entidades de financiación");
    expect(t).toContain("borremos");
    expect(t).toContain("https://x.co/legal/aviso_privacidad");
  });
});
