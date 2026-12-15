import { describe, expect, it } from "vitest";
import { crc32, safeText, toCsv, toXlsx } from "./export";
import { parseRange, previousMonth } from "./accounting-export";

type R = { a: string; n: number | null };
const cols = [
  { header: "Nombre", value: (r: R) => r.a },
  { header: "Valor", value: (r: R) => r.n },
];

describe("CSV", () => {
  it("usa BOM, punto y coma y comillas cuando hace falta", () => {
    const out = toCsv<R>([{ a: 'Autos "A"; SAS', n: 1500000 }, { a: "Beto", n: null }], cols);
    expect(out.startsWith("﻿")).toBe(true);
    expect(out).toBe('﻿Nombre;Valor\r\n"Autos ""A""; SAS";1500000\r\nBeto;\r\n');
  });
  it("neutraliza fórmulas", () => {
    expect(safeText("=HYPERLINK(\"x\")")).toBe("'=HYPERLINK(\"x\")");
    expect(safeText("+57 300")).toBe("'+57 300");
    expect(safeText("Normal")).toBe("Normal");
    expect(toCsv<R>([{ a: "@SUM(A1)", n: 1 }], cols)).toContain("'@SUM(A1)");
  });
});

describe("XLSX", () => {
  it("arma un zip válido", () => {
    const z = toXlsx<R>([{ a: "Ñandú & <cía>", n: 42 }], cols, "Comisiones");
    expect([...z.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const text = new TextDecoder().decode(z);
    expect(text).toContain("Ñandú &amp; &lt;cía&gt;");
    expect(text).toContain('<v>42</v>');
  });
  it("crc32 conocido", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });
});

describe("rango de fechas", () => {
  it("acepta rangos válidos y rechaza los demás", () => {
    expect(parseRange("2026-12-01", "2026-12-31")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(parseRange("2026-12-31", "2026-12-01")).toBeNull();
    expect(parseRange("2024-01-01", "2026-12-31")).toBeNull();
    expect(parseRange("2026-02-30", "2026-03-01")).toBeNull();
    expect(parseRange("x", null)).toBeNull();
  });
  it("mes anterior en hora de Colombia", () => {
    expect(previousMonth(new Date("2026-12-15T18:00:00Z"))).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    // 1 de enero a las 02:00 UTC todavía es 31 de diciembre en Colombia.
    expect(previousMonth(new Date("2027-01-01T02:00:00Z"))).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(previousMonth(new Date("2026-01-10T12:00:00Z"))).toEqual({ from: "2025-12-01", to: "2025-12-31" });
  });
});
