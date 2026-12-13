import "server-only";
import { cache } from "react";
import { createPublicClient } from "@/lib/supabase/public";

export type PublicVehicle = {
  id: string; org_id: string; model_year: number; vehicle_class: string; color: string | null;
  mileage_km: number | null; features: unknown; price_cop: number; negotiable: boolean;
  accepts_tradein: boolean; financeable: boolean; location_city_code: string; location_zone: string | null;
  description: string | null; plate_last_char: string; status: "disponible" | "separado"; service_type: string;
  make_name: string | null; line_name: string | null; version_name: string | null; version_is_generic: boolean | null;
  org_slug: string; org_name: string;
  seller_name: string; seller_phone: string; seller_address: string; seller_doc_type: string;
  seller_doc_number: string; seller_email: string; seller_city_code: string;
};
export type PublicPhoto = { file_id: string; angle: string | null; sort_order: number };
export type ShareInfo = {
  vehicle_id: string; mode: "con_marca" | "en_blanco";
  sharer_org_id: string; sharer_name: string | null; sharer_phone: string | null; sharer_slug: string | null;
};

const UUID = /^[0-9a-f-]{36}$/i;
const CODE = /^[2-9a-z]{8}$/i;

/** Vehículo publicado con sus fotos. `cache` evita consultar dos veces (metadata + página). */
export const loadPublicVehicle = cache(async (id: string) => {
  if (!UUID.test(id)) return null;
  const db = createPublicClient();
  const [{ data: v }, { data: photos }] = await Promise.all([
    db.from("public_vehicles").select("*").eq("id", id).maybeSingle<PublicVehicle>(),
    db.from("public_vehicle_photos").select("file_id, angle, sort_order").eq("vehicle_id", id).order("sort_order"),
  ]);
  if (!v) return null;
  return { vehicle: v, photos: (photos ?? []) as PublicPhoto[] };
});

export const resolveShare = cache(async (code: string) => {
  if (!CODE.test(code)) return null;
  const { data } = await createPublicClient().rpc("resolve_share_link", { p_code: code });
  return ((data as ShareInfo[] | null)?.[0]) ?? null;
});

export function publicTitle(v: Pick<PublicVehicle, "make_name" | "line_name" | "version_name" | "version_is_generic" | "model_year">) {
  if (!v.make_name || !v.line_name) return `Vehículo ${v.model_year}`;
  return `${v.make_name} ${v.line_name}${v.version_is_generic || !v.version_name ? "" : ` ${v.version_name}`} ${v.model_year}`;
}

/** Municipios de la red inicial (DIVIPOLA). */
const cities: Record<string, string> = {
  "63001": "Armenia", "63130": "Calarcá", "63470": "Montenegro", "63190": "Circasia",
};
export const cityName = (code: string | null | undefined) => (code && cities[code]) || code || "";

export const docTypeLabel: Record<string, string> = {
  NIT: "NIT", CC: "C.C.", CE: "C.E.", PAS: "Pasaporte", PPT: "PPT",
};

export function featureList(f: unknown): string[] {
  return Array.isArray(f) ? f.filter((x): x is string => typeof x === "string" && x.length > 0).slice(0, 30) : [];
}

export const photoUrl = (fileId: string) => `/api/fotos/${fileId}`;
