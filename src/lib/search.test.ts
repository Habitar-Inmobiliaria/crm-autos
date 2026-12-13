import { describe, expect, it } from "vitest";
import { matchesText, parseFilters } from "./search";

describe("buscador", () => {
  it("lee filtros de la URL y descarta valores inválidos", () => {
    expect(parseFilters({ q: "  Mazda ", clase: "camioneta", precioMax: "80.000.000", anioMin: "2018" }))
      .toEqual({ q: "Mazda", clase: "camioneta", precioMax: 80000000, anioMin: 2018 });
    expect(parseFilters({ clase: "nave", precioMax: "abc", anioMin: ["2015", "2020"] }))
      .toEqual({ q: "", clase: "", precioMax: null, anioMin: 2015 });
  });
  it("busca por palabras, sin tildes ni mayúsculas", () => {
    expect(matchesText("Renault Logan Life 2019", "logan renault")).toBe(true);
    expect(matchesText("Citroën C3 2020", "citroen")).toBe(true);
    expect(matchesText("Mazda 3 2018", "cx-5")).toBe(false);
    expect(matchesText("Mazda 3 2018", "")).toBe(true);
  });
});
