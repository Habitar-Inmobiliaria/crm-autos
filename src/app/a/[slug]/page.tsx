import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { brand } from "@/config/brand";
import { SearchForm } from "@/components/ficha/search-form";
import { VehicleCard } from "@/components/ficha/vehicle-card";
import { cityName, docTypeLabel, photoUrl, publicTitle, type PublicVehicle } from "@/lib/public-vehicle";
import { matchesText, parseFilters } from "@/lib/search";
import { createPublicClient } from "@/lib/supabase/public";
import { waLink } from "@/lib/whatsapp";

type PublicOrg = {
  org_id: string; slug: string; display_name: string; kind: string; legal_name: string; doc_type: string;
  doc_number: string; address: string; city_code: string; phone: string; email: string;
};
type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const loadOrg = cache(async (slug: string) => {
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) return null;
  const { data } = await createPublicClient().from("public_orgs").select("*").eq("slug", slug).maybeSingle<PublicOrg>();
  return data;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const org = await loadOrg((await params).slug);
  if (!org) return { title: "Página no disponible" };
  return {
    title: { absolute: `${org.display_name} · Vehículos usados en ${cityName(org.city_code)}` },
    description: `Inventario de ${org.display_name}. Escríbenos por WhatsApp.`,
    alternates: { canonical: `/a/${org.slug}` },
  };
}

/**
 * Sitio Vitrina del aliado (H-22) con buscador. Mientras no haya dominio
 * propio vive en /a/<slug>; con dominio pasará a <slug>.<dominio>.
 * Sin formulario de datos: el contacto es por WhatsApp, así la página no
 * recoge datos personales (el formulario con autorización llega con leads).
 */
export default async function Page({ params, searchParams }: Props) {
  const { slug } = await params;
  const org = await loadOrg(slug);
  if (!org) notFound();
  const f = parseFilters(await searchParams);

  const db = createPublicClient();
  let query = db.from("public_vehicles").select("*").eq("org_id", org.org_id)
    .order("published_at", { ascending: false }).limit(200);
  if (f.clase) query = query.eq("vehicle_class", f.clase);
  if (f.precioMax) query = query.lte("price_cop", f.precioMax);
  if (f.anioMin) query = query.gte("model_year", f.anioMin);
  const { data } = await query;
  const vehicles = ((data ?? []) as PublicVehicle[]).filter((v) => matchesText(publicTitle(v), f.q));

  const ids = vehicles.map((v) => v.id);
  const { data: photos } = ids.length
    ? await db.from("public_vehicle_photos").select("vehicle_id, file_id, sort_order").in("vehicle_id", ids).order("sort_order")
    : { data: [] };
  const cover = new Map<string, string>();
  for (const p of (photos ?? []) as { vehicle_id: string; file_id: string }[]) {
    if (!cover.has(p.vehicle_id)) cover.set(p.vehicle_id, p.file_id);
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col gap-6 px-4 py-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-asfalto text-xl font-bold text-white">
            {org.display_name.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <h1 className="font-titulo text-2xl font-bold">{org.display_name}</h1>
            <p className="text-sm text-niebla">Vehículos usados en {cityName(org.city_code)}</p>
          </div>
        </div>
        <a href={waLink(`Hola ${org.display_name}, vi su página y quiero información.`, org.phone)} target="_blank" rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center justify-center rounded-md bg-whatsapp px-4 font-semibold text-white">
          Escribir por WhatsApp
        </a>
      </header>

      <SearchForm f={f} action={`/a/${org.slug}`} />
      <p className="text-sm text-niebla">{vehicles.length} {vehicles.length === 1 ? "vehículo" : "vehículos"}</p>

      {vehicles.length === 0 ? (
        <p className="rounded-lg border border-borde bg-superficie p-6 text-center text-grafito">
          No encontramos vehículos con esos filtros. Escríbenos y te ayudamos a buscarlo.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {vehicles.map((v) => {
            const c = cover.get(v.id);
            return (
              <VehicleCard key={v.id} href={`/vehiculo/${v.id}`} title={publicTitle(v)} price={v.price_cop}
                year={v.model_year} mileage={v.mileage_km}
                place={[v.location_zone, cityName(v.location_city_code)].filter(Boolean).join(", ")}
                photo={c ? photoUrl(c) : null} badge={v.status === "separado" ? "Separado" : undefined} />
            );
          })}
        </div>
      )}

      {/* Ley 1480 de 2011, arts. 50 y 53 */}
      <footer className="mt-auto flex flex-col gap-1 border-t border-borde pt-4 text-sm text-grafito">
        <p className="font-semibold">{org.legal_name}</p>
        <p>{docTypeLabel[org.doc_type] ?? org.doc_type} {org.doc_number} · {org.address}, {cityName(org.city_code)}</p>
        <p>Tel. {org.phone} · {org.email}</p>
        <p className="text-xs text-niebla">
          Página creada con {brand.name}, plataforma tecnológica que publica la oferta del vendedor y no es parte de la compraventa.
          Datos de los vehículos declarados por el vendedor.
        </p>
      </footer>
    </main>
  );
}
