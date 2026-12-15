import { describe, expect, it } from "vitest";
import { bogotaDate, messageDbError } from "./messages";

describe("mensajes", () => {
  it("traduce bloqueos de la Ley 2300", () => {
    expect(messageDbError({ code: "P2300", message: "Envío comercial bloqueado: limite_semanal" })).toMatch(/esta semana/);
    expect(messageDbError({ code: "P2300", message: "Envío comercial bloqueado: domingo_o_festivo" })).toMatch(/domingos/);
    expect(messageDbError({ code: "XX000", message: "detalle interno" })).not.toMatch(/interno/);
  });
  it("interpreta fechas en hora de Colombia", () => {
    expect(bogotaDate("2026-12-18", "15:30")?.toISOString()).toBe("2026-12-18T20:30:00.000Z");
    expect(bogotaDate("18/12/2026", "15:30")).toBeNull();
  });
});
