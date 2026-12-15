import { describe, expect, it } from "vitest";
import { shareLinks } from "./share";

describe("shareLinks", () => {
  const l = shareLinks("https://x.test/v/ABCD2345", "Mazda 3 2021 · $86.000.000");
  it("codifica la URL y el título", () => {
    expect(l.facebook).toBe("https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fx.test%2Fv%2FABCD2345");
    expect(l.x).toContain("text=Mazda%203%202021");
    expect(l.whatsapp.startsWith("https://wa.me/?text=")).toBe(true);
  });
  it("arma el correo sin destinatario", () => {
    expect(l.correo.startsWith("mailto:?subject=")).toBe(true);
    expect(decodeURIComponent(l.correo)).toContain("https://x.test/v/ABCD2345");
  });
});
