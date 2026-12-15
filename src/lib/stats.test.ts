import { describe, expect, it } from "vitest";
import { monthLabel, parsePeriod, periodRange, todayInBogota } from "./stats";

describe("estadísticas: periodos", () => {
  // 1 de enero 03:00 UTC = 31 de diciembre 22:00 en Bogotá.
  const lateNight = new Date("2027-01-01T03:00:00Z");

  it("usa la fecha de Colombia, no la UTC", () => {
    expect(todayInBogota(lateNight)).toBe("2026-12-31");
  });
  it("este mes va del día 1 a mañana", () => {
    expect(periodRange("mes", lateNight)).toEqual({ from: "2026-12-01", to: "2027-01-01" });
  });
  it("30 días incluye hoy", () => {
    expect(periodRange("30", lateNight)).toEqual({ from: "2026-12-02", to: "2027-01-01" });
  });
  it("valores desconocidos caen al periodo por defecto", () => {
    expect(parsePeriod("999")).toBe("90");
    expect(parsePeriod(["mes"])).toBe("mes");
    expect(parsePeriod(undefined)).toBe("90");
  });
  it("etiqueta de mes corta", () => {
    expect(monthLabel("2026-12")).toBe("dic 26");
  });
});
