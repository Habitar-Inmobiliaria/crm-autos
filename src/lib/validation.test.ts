import { describe, expect, it } from "vitest";
import { mobileCoSchema, plateSchema, slugify, slugSchema } from "./validation";

describe("placa", () => {
  it("normaliza y acepta formatos colombianos", () => {
    expect(plateSchema.parse("abc 123")).toBe("ABC123");
    expect(plateSchema.parse("abc-12d")).toBe("ABC12D");
  });
  it("rechaza formatos inválidos", () => {
    expect(plateSchema.safeParse("AB1234").success).toBe(false);
  });
});

describe("celular", () => {
  it("lleva a E.164", () => {
    expect(mobileCoSchema.parse("300 123 4567")).toBe("+573001234567");
    expect(mobileCoSchema.parse("+57 300 123 4567")).toBe("+573001234567");
    expect(mobileCoSchema.parse("573001234567")).toBe("+573001234567");
  });
  it("rechaza fijos y números cortos", () => {
    expect(mobileCoSchema.safeParse("6067401234").success).toBe(false);
    expect(mobileCoSchema.safeParse("300123").success).toBe(false);
  });
});

describe("subdominio", () => {
  it("genera slugs limpios desde el nombre", () => {
    expect(slugify("Autos Armenia Ñandú & Cía.")).toBe("autos-armenia-nandu-cia");
  });
  it("valida como la base", () => {
    expect(slugSchema.safeParse("ok-123").success).toBe(true);
    expect(slugSchema.safeParse("a").success).toBe(false);
    expect(slugSchema.safeParse("mal--slug").success).toBe(false);
    expect(slugSchema.safeParse("-x-").success).toBe(false);
  });
});
