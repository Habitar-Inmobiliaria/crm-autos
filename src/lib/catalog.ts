import "server-only";
import type { createClient } from "@/lib/supabase/server";

export type Catalog = {
  makes: { id: number; name: string }[];
  lines: { id: number; make_id: number; name: string }[];
  versions: { id: number; line_id: number; name: string; year_from: number | null; year_to: number | null; is_generic: boolean }[];
};

export async function loadCatalog(supabase: Awaited<ReturnType<typeof createClient>>): Promise<Catalog> {
  const [makes, lines, versions] = await Promise.all([
    supabase.from("catalog_makes").select("id, name").order("name"),
    supabase.from("catalog_lines").select("id, make_id, name").order("name"),
    supabase.from("catalog_versions").select("id, line_id, name, year_from, year_to, is_generic").order("name").limit(5000),
  ]);
  if (makes.error || lines.error || versions.error) throw makes.error ?? lines.error ?? versions.error;
  return { makes: makes.data, lines: lines.data, versions: versions.data };
}
