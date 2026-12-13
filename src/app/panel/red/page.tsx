import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { SearchForm } from "@/components/ficha/search-form";
import { VehicleCard } from "@/components/ficha/vehicle-card";
import { requirePanelAccess } from "@/lib/gate";
import { cityName } from "@/lib/public-vehicle";
import { matchesText, parseFilters } from "@/lib/search";
import { vehicleTitle, type CatalogJoin } from "@/lib/vehicles";
import { waLink } from "@/lib/whatsapp";

export const metadata: Metadata = { title: "Red de aliados" };

type NetVehicle = {
  id: string; org_id: string; org_name: string; version_id: number | null; model_year: number; vehicle_class: string;
  mileage_km: number | null; price_cop: number; status: string; location_city_code: string; location_zone: string | null;
  ally_commission_pct: number | null; ally_commission_fixed_cop: number | null;
};
type Ally = {
  org_id: string; display_name: string; kind: string; slug: string; city_code: string; phone: string;
  vehicles_count: number; is_mine: boolean;
};

const kindLabel: Record<string, string> = { compraventa: "Compraventa", comisionista: "Comisionista" };
const money = (n: number) => new Intl.NumberFormat("es-CO").format(n);

/** Inventario de la red (H-12) y tarjetas de aliados. Nunca placa, VIN ni datos del dueño. */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = parseFilters(await searchParams);
  const { supabase, active } = await requirePanelAccess();

  let query = supabase.from("network_vehicles")
    .select("id, org_id, org_name, version_id, model_year, vehicle_class, mileage_km, price_cop, status, location_city_code, location_zone, ally_commission_pct, ally_commission_fixed_cop")
    .neq("org_id", active.org_id).order("published_at", { ascending: false }).limit(200);
  if (f.clase) query = query.eq("vehicle_class", f.clase);
  if (f.precioMax) query = query.lte("price_cop", f.precioMax);
  if (f.anioMin) query = query.gte("model_year", f.anioMin);

  const [{ data: vehicles }, { data: allies }] = await Promise.all([
    query,
    supabase.from("network_allies").select("*").order("display_name"),
  ]);
  const list = (vehicles ?? []) as NetVehicle[];
  const ids = list.map((v) => v.id);
  const versionIds = Array.from(new Set(list.map((v) => v.version_id).filter((x): x is number => x != null)));

  const versionsReq = versionIds.length
    ? supabase.from("catalog_versions").select("id, name, is_generic, catalog_lines(name, catalog_makes(name))").in("id", versionIds)
    : null;
  const photosReq = ids.length
    ? supabase.from("network_vehicle_photos").select("vehicle_id, file_id, sort_order").in("vehicle_id", ids).order("sort_order")
    : null;
  const [versionsRes, photosRes] = await Promise.all([versionsReq, photosReq]);

  const vMap = new Map<number, CatalogJoin>();
  for (const v of (versionsRes?.data ?? []) as unknown as (NonNullable<CatalogJoin> & { id: number })[]) vMap.set(v.id, v);
  const cover = new Map<string, string>();
  for (const p of (photosRes?.data ?? []) as { vehicle_id: string; file_id: string }[]) {
    if (!cover.has(p.vehicle_id)) cover.set(p.vehicle_id, p.file_id);
  }
  const allyList = (allies ?? []) as Ally[];
  const phoneOf = new Map(allyList.map((a) => [a.org_id, a.phone]));

  const shown = list
    .map((v) => ({ v, title: vehicleTitle(v.version_id != null ? vMap.get(v.version_id) ?? null : null, v.model_year) }))
    .filter(({ title }) => matchesText(title, f.q));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-[28px] leading-9 font-bold">Red de aliados</h1>
        <p className="text-grafito">Carros que otros aliados abrieron a la red. Para venderlo, habla con el dueño y acuerden la co-venta.</p>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Vehículos de la red</h2>
        <SearchForm f={f} action="/panel/red" />
        {shown.length === 0 && <p className="text-niebla">No hay vehículos de la red con esos filtros.</p>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map(({ v, title }) => {
            const commission = v.ally_commission_pct != null
              ? `Comisión al aliado: ${v.ally_commission_pct} %`
              : v.ally_commission_fixed_cop != null
                ? `Comisión al aliado: $${money(v.ally_commission_fixed_cop)}`
                : "Comisión: a convenir";
            const phone = phoneOf.get(v.org_id);
            const coverId = cover.get(v.id);
            return (
              <VehicleCard key={v.id} title={title} price={v.price_cop} year={v.model_year} mileage={v.mileage_km}
                place={[v.location_zone, cityName(v.location_city_code)].filter(Boolean).join(", ")}
                photo={coverId ? `/api/red/fotos/${coverId}` : null}
                badge={v.status === "separado" ? "Separado" : undefined}
                footer={
                  <div className="flex flex-col gap-2 text-sm">
                    <p><span className="font-semibold">{v.org_name}</span> · {commission}</p>
                    {phone && (
                      <a className="inline-flex min-h-11 items-center justify-center rounded-md bg-whatsapp px-3 font-semibold text-white"
                        href={waLink(`Hola, soy de ${active.org_name}. Tengo un posible comprador para el ${title} que tienes en la red.`, phone)}
                        target="_blank" rel="noopener noreferrer">Hablar con el aliado</a>
                    )}
                  </div>
                } />
            );
          })}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Aliados ({allyList.length})</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {allyList.map((a) => (
            <Card key={a.org_id} className="flex flex-col gap-2">
              <div className="flex items-center gap-3">
                <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-asfalto text-lg font-bold text-white">
                  {a.display_name.slice(0, 1).toUpperCase()}
                </span>
                <div>
                  <p className="font-semibold">{a.display_name}{a.is_mine && <span className="text-niebla"> (tú)</span>}</p>
                  <p className="text-sm text-niebla">
                    {kindLabel[a.kind] ?? a.kind} · {cityName(a.city_code)} · {a.vehicles_count} en la red
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3 text-sm">
                <a className="text-enlace underline" href={`/a/${a.slug}`} target="_blank" rel="noopener">Ver su página</a>
                {!a.is_mine && (
                  <a className="text-enlace underline" href={waLink(`Hola, soy de ${active.org_name}, aliado de la red.`, a.phone)}
                    target="_blank" rel="noopener noreferrer">WhatsApp</a>
                )}
              </div>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
