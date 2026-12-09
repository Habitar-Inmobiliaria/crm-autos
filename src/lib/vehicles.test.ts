import { describe, expect, it } from "vitest";
import { vehicleSchema } from "./vehicles";

const base = {
  versionId: "12", plate: "abc 12d", modelYear: "2019", vehicleClass: "automovil",
  mileageKm: "45.000", priceCop: "$ 48.500.000", negotiable: "on",
};

describe("formulario de vehículo", () => {
  it("normaliza placa, kilometraje y precio en formato colombiano", () => {
    const v = vehicleSchema.parse(base);
    expect(v.plate).toBe("ABC12D");
    expect(v.mileageKm).toBe(45000);
    expect(v.priceCop).toBe(48500000);
    expect(v.negotiable).toBe(true);
    expect(v.financeable).toBe(false);
    expect(v.allyCommissionPct).toBeNull();
  });
  it("exige catálogo (sin texto libre en marca, línea y versión)", () => {
    expect(vehicleSchema.safeParse({ ...base, versionId: "" }).success).toBe(false);
  });
  it("rechaza precios absurdos y comisiones mayores a 20 %", () => {
    expect(vehicleSchema.safeParse({ ...base, priceCop: "48500" }).success).toBe(false);
    expect(vehicleSchema.safeParse({ ...base, allyCommissionPct: "25" }).success).toBe(false);
    expect(vehicleSchema.parse({ ...base, allyCommissionPct: "2,5" }).allyCommissionPct).toBe(2.5);
  });
});
