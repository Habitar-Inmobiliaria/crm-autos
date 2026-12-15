import { describe, expect, it } from "vitest";
import { isOverdue, newTicketSchema, ticketDbError, todayBogota, ticketUpdateSchema } from "./tickets";

describe("tickets", () => {
  it("valida el ticket nuevo y convierte vacíos en null", () => {
    const r = newTicketSchema.safeParse({
      vehicleId: "0a000000-0000-0000-0000-0000000000a1", kind: "traspaso", title: "  Traspaso AAA111 ",
      leadId: "", assignedTo: "", dueOn: "",
    });
    expect(r.success && r.data).toMatchObject({ title: "Traspaso AAA111", leadId: null, assignedTo: null, dueOn: null });
  });
  it("rechaza tipos inventados y títulos cortos", () => {
    expect(newTicketSchema.safeParse({ vehicleId: "0a000000-0000-0000-0000-0000000000a1", kind: "x", title: "ok", leadId: "", assignedTo: "", dueOn: "" }).success).toBe(false);
  });
  it("valida la actualización", () => {
    const r = ticketUpdateSchema.safeParse({ status: "resuelto", assignedTo: "", dueOn: "2026-12-20", thirdPartyKind: "perito", thirdPartyName: "CDA", closeNote: "" });
    expect(r.success && r.data.closeNote).toBe(null);
    expect(ticketUpdateSchema.safeParse({ status: "hackeado", assignedTo: "", dueOn: "", thirdPartyKind: "", thirdPartyName: "", closeNote: "" }).success).toBe(false);
  });
  it("traduce errores conocidos y oculta los demás", () => {
    expect(ticketDbError({ message: "ERROR: Hay requisitos obligatorios pendientes" })).toBe("Hay requisitos obligatorios pendientes");
    expect(ticketDbError({ message: "relation app.x does not exist" })).toBe("No se pudo guardar. Intenta de nuevo.");
  });
  it("calcula vencimiento en hora de Colombia", () => {
    expect(todayBogota(new Date("2026-12-16T03:00:00Z"))).toBe("2026-12-15");
    expect(isOverdue("2026-12-14", "abierto", "2026-12-15")).toBe(true);
    expect(isOverdue("2026-12-14", "resuelto", "2026-12-15")).toBe(false);
    expect(isOverdue(null, "abierto", "2026-12-15")).toBe(false);
  });
});
