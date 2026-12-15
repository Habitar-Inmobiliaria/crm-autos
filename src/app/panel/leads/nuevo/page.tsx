import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";
import { formatCop, vehicleTitle, type CatalogJoin } from "@/lib/vehicles";
import { LeadForm } from "./lead-form";

export const metadata: Metadata = { title: "Registrar lead" };

export default async function Page() {
  const { supabase, active } = await requirePanelAccess();
  const { data } = await supabase.from("vehicles")
    .select("id, plate, model_year, price_cop, catalog_versions(name, is_generic, catalog_lines(name, catalog_makes(name)))")
    .eq("org_id", active.org_id).in("status", ["disponible", "separado"]).order("updated_at", { ascending: false }).limit(200);
  const vehicles = ((data ?? []) as unknown as { id: string; plate: string; model_year: number; price_cop: number; catalog_versions: CatalogJoin }[])
    .map((v) => ({ id: v.id, label: `${vehicleTitle(v.catalog_versions, v.model_year)} · ${v.plate} · ${formatCop(v.price_cop)}` }));
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="text-[28px] leading-9 font-bold">Registrar lead</h1>
      <Card><LeadForm vehicles={vehicles} /></Card>
    </div>
  );
}
