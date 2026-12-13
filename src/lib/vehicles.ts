import { z } from "zod";
import { plateSchema } from "@/lib/validation";

export const vehicleClasses = {
  automovil: "Automóvil", camioneta: "Camioneta", campero: "Campero",
  pickup: "Pick-up", van: "Van", moto: "Moto",
} as const;

export const statusLabels = {
  borrador: "Borrador", disponible: "Disponible", separado: "Separado",
  vendido: "Vendido", retirado: "Retirado", bloqueado: "Bloqueado por staff",
} as const;

export const visibilityLabels = {
  privada: "Privada (solo tu equipo)", red: "Red de aliados", publica: "Pública (red y web)",
} as const;

export const blockerLabels: Record<string, string> = {
  identidad_sin_verificar: "Tu identidad comercial aún no está verificada (Ley 1480, art. 53)",
  sin_mandato: "Falta el soporte de propiedad o mandato para vender",
  menos_de_8_fotos: "Faltan fotos: se requieren mínimo 8",
};

const intFromForm = (min: number, max: number, msg: string) =>
  z.string().transform((v) => Number(v.replace(/[^\d]/g, "") || "NaN")).pipe(z.number(msg).int().min(min, msg).max(max, msg));
const checkbox = z.preprocess((v) => v === "on" || v === "true", z.boolean());

const year = new Date().getFullYear();

export const vehicleSchema = z.object({
  versionId: z.coerce.number().int().positive("Elige marca, línea y versión"),
  plate: plateSchema,
  modelYear: intFromForm(1950, year + 1, "Año inválido"),
  vehicleClass: z.enum(Object.keys(vehicleClasses) as [keyof typeof vehicleClasses]),
  serviceType: z.enum(["particular", "publico", "oficial"]).default("particular"),
  color: z.string().trim().max(40).optional().transform((v) => v || null),
  mileageKm: intFromForm(0, 2_000_000, "Kilometraje inválido"),
  priceCop: intFromForm(1_000_000, 5_000_000_000, "Precio entre $1.000.000 y $5.000.000.000"),
  negotiable: checkbox,
  acceptsTradein: checkbox,
  financeable: checkbox,
  allyCommissionPct: z.string().optional()
    .transform((v) => (v ? Number(v.replace(",", ".")) : null))
    .pipe(z.number().min(0, "Comisión entre 0 y 20 %").max(20, "Comisión entre 0 y 20 %").nullable()),
  locationZone: z.string().trim().max(60).optional().transform((v) => v || null),
  description: z.string().trim().max(2000).optional().transform((v) => v || null),
});

export type VehicleInput = z.infer<typeof vehicleSchema>;

export function toRow(v: VehicleInput) {
  return {
    version_id: v.versionId, plate: v.plate, model_year: v.modelYear, vehicle_class: v.vehicleClass,
    service_type: v.serviceType, color: v.color, mileage_km: v.mileageKm, price_cop: v.priceCop,
    negotiable: v.negotiable, accepts_tradein: v.acceptsTradein, financeable: v.financeable,
    ally_commission_pct: v.allyCommissionPct, location_zone: v.locationZone, description: v.description,
  };
}

export const formatCop = (n: number) =>
  new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(n);

/** "Mazda CX-5 · Versión por confirmar" a partir del join del catálogo. */
export type CatalogJoin = { name: string; is_generic: boolean; catalog_lines: { name: string; catalog_makes: { name: string } } } | null;
export function vehicleTitle(v: CatalogJoin, year?: number) {
  if (!v) return "Vehículo sin catálogo";
  const base = `${v.catalog_lines.catalog_makes.name} ${v.catalog_lines.name}`;
  return `${base}${v.is_generic ? "" : ` ${v.name}`}${year ? ` ${year}` : ""}`;
}
