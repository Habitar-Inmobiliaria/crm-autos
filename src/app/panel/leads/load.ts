import "server-only";
import type { createClient } from "@/lib/supabase/server";
import type { CatalogJoin } from "@/lib/vehicles";

/** Nombres de catálogo para una lista de versiones (una sola consulta). */
export async function versionNames(supabase: Awaited<ReturnType<typeof createClient>>, ids: (number | null)[]) {
  const unique = Array.from(new Set(ids.filter((x): x is number => x != null)));
  const map = new Map<number, CatalogJoin>();
  if (!unique.length) return map;
  const { data } = await supabase.from("catalog_versions")
    .select("id, name, is_generic, catalog_lines(name, catalog_makes(name))").in("id", unique);
  for (const v of (data ?? []) as unknown as (NonNullable<CatalogJoin> & { id: number })[]) map.set(v.id, v);
  return map;
}

export type BoardRow = {
  id: string; stage: string; stage_changed_at: string; next_action_at: string | null; updated_at: string;
  vehicle_id: string | null; wants: Record<string, unknown> | null; financing_status: string | null;
  contact_name: string | null; contact_phone: string | null; source: string; assigned_name: string | null;
  vehicle_year: number | null; vehicle_price_cop: number | null; vehicle_version_id: number | null;
  vehicle_from_network: boolean; has_consent: boolean; can_market: boolean;
};
