import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink, Card } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";
import { formatCop, vehicleTitle, type CatalogJoin } from "@/lib/vehicles";
import { StateControls } from "./state-controls";

export const metadata: Metadata = { title: "Inventario" };

const VEHICLE_SELECT =
  "id, plate, model_year, price_cop, mileage_km, status, visibility, updated_at, " +
  "catalog_versions(name, is_generic, catalog_lines(name, catalog_makes(name))), " +
  "vehicle_media(id, file_id, kind, sort_order)";

type Row = {
  id: string; plate: string; model_year: number; price_cop: number; mileage_km: number | null;
  status: string; visibility: string; catalog_versions: CatalogJoin;
  vehicle_media: { file_id: string; kind: string; sort_order: number }[];
};

export default async function Page() {
  const { supabase, active } = await requirePanelAccess();
  const { data, error } = await supabase.from("vehicles").select(VEHICLE_SELECT)
    .eq("org_id", active.org_id).not("status", "in", "(vendido,retirado)")
    .order("updated_at", { ascending: false }).limit(200);
  if (error) throw error;
  const rows = (data ?? []) as unknown as Row[];
  const readOnly = active.role === "solo_lectura";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] leading-9 font-bold">Inventario <span className="text-niebla">({rows.length})</span></h1>
        {!readOnly && <ButtonLink href="/panel/inventario/nuevo">Agregar vehículo</ButtonLink>}
      </div>
      {rows.length === 0 ? (
        <Card>
          <p className="text-grafito">Aún no tienes vehículos. Empieza por el que más quieras mover esta semana.</p>
        </Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {rows.map((v) => {
            const photos = v.vehicle_media.filter((m) => m.kind === "foto").sort((a, b) => a.sort_order - b.sort_order);
            return (
              <li key={v.id} className="flex gap-3 rounded-lg border border-borde bg-superficie p-3">
                <Link href={`/panel/inventario/${v.id}`} className="shrink-0">
                  {photos[0] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/archivos/${photos[0].file_id}`} alt="" width={112} height={84} loading="lazy"
                      className="h-[84px] w-[112px] rounded-md object-cover" />
                  ) : (
                    <div className="flex h-[84px] w-[112px] items-center justify-center rounded-md bg-neutro-bg text-xs text-niebla">Sin fotos</div>
                  )}
                </Link>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Link href={`/panel/inventario/${v.id}`} className="truncate font-semibold hover:underline">
                    {vehicleTitle(v.catalog_versions, v.model_year)}
                  </Link>
                  <p className="text-sm text-grafito">
                    {formatCop(v.price_cop)} · {v.plate} · {photos.length} fotos
                  </p>
                  <StateControls id={v.id} status={v.status} visibility={v.visibility} readOnly={readOnly} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
