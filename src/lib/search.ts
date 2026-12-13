import { vehicleClasses } from "@/lib/vehicles";

/** Filtros del buscador (red y Vitrina), leídos de la URL para que se puedan compartir. */
export type VehicleFilters = { q: string; clase: string; precioMax: number | null; anioMin: number | null };

export function parseFilters(sp: Record<string, string | string[] | undefined>): VehicleFilters {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k][0] : sp[k]) ?? "";
  const num = (k: string) => { const n = Number(one(k).replace(/[^\d]/g, "")); return n > 0 ? n : null; };
  const clase = one("clase");
  return {
    q: one("q").trim().slice(0, 60),
    clase: clase in vehicleClasses ? clase : "",
    precioMax: num("precioMax"),
    anioMin: num("anioMin"),
  };
}

/** Texto libre contra marca, línea y versión ya resueltas. */
export function matchesText(title: string, q: string) {
  if (!q) return true;
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const t = norm(title);
  return norm(q).split(/\s+/).filter(Boolean).every((w) => t.includes(w));
}
