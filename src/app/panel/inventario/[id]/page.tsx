import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Card } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";
import { loadCatalog } from "@/lib/catalog";
import { blockerLabels, vehicleTitle, type CatalogJoin } from "@/lib/vehicles";
import { StateControls } from "../state-controls";
import { VehicleForm } from "../vehicle-form";
import { updateVehicle } from "../actions";
import { PhotoUploader } from "./photo-uploader";
import { MandateUpload } from "./mandate-upload";
import { SharePanel } from "./share-panel";
import { RuntCheck } from "./runt-check";
import { appUrl } from "@/config/brand";

export const metadata: Metadata = { title: "Vehículo" };

export default async function Page({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ nuevo?: string }>;
}) {
  const { id } = await params;
  const { nuevo } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, active } = await requirePanelAccess();

  const { data: v } = await supabase.from("vehicles")
    .select("*, catalog_versions(id, name, is_generic, line_id, catalog_lines(id, make_id, name, catalog_makes(name))), vehicle_media(id, file_id, kind, angle, sort_order)")
    .eq("id", id).maybeSingle();
  if (!v) notFound();
  const [catalog, { data: blockers }] = await Promise.all([
    loadCatalog(supabase),
    supabase.rpc("publish_blockers", { p_vehicle: id }),
  ]);

  const readOnly = active.role === "solo_lectura";
  const version = v.catalog_versions as (CatalogJoin & { id: number; catalog_lines: { id: number; make_id: number } }) | null;
  const photos = (v.vehicle_media as { id: string; file_id: string; kind: string; angle: string | null; sort_order: number }[])
    .filter((m) => m.kind === "foto").sort((a, b) => a.sort_order - b.sort_order);
  const missing = ((blockers ?? []) as string[]).map((b) => blockerLabels[b] ?? b);

  return (
    <div className="flex flex-col gap-4">
      <Link href="/panel/inventario" className="text-sm text-enlace">← Inventario</Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-[28px] leading-9 font-bold">{vehicleTitle(version, v.model_year)}</h1>
          <p className="text-sm text-niebla">Placa {v.plate} (privada)</p>
        </div>
        <StateControls id={v.id} status={v.status} visibility={v.visibility} readOnly={readOnly} />
      </div>

      {nuevo && <Alert tone="ok">Vehículo guardado como borrador privado. Ahora sube las fotos y el mandato.</Alert>}
      {missing.length > 0 ? (
        <Alert tone="aviso">
          <strong>Para publicarlo en la red o la web falta:</strong>
          <ul className="mt-1 list-disc pl-5">{missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </Alert>
      ) : (
        <Alert tone="ok">Cumple los requisitos para publicarse en la red y la web.</Alert>
      )}

      {v.visibility === "publica" && ["disponible", "separado"].includes(v.status) && (
        <Card>
          <h2 className="mb-1 text-xl font-semibold">Compartir ficha</h2>
          <p className="mb-3 text-sm text-niebla">
            Vista directa: <a className="text-enlace" href={`/vehiculo/${v.id}`} target="_blank" rel="noopener">ver ficha pública</a>
          </p>
          <SharePanel vehicleId={v.id} title={vehicleTitle(version, v.model_year)} appUrl={appUrl} />
        </Card>
      )}
      <Card>
        <h2 className="mb-3 text-xl font-semibold">Fotos</h2>
        <PhotoUploader vehicleId={v.id} photos={photos} readOnly={readOnly} />
      </Card>
      <Card>
        <h2 className="mb-3 text-xl font-semibold">Soporte de propiedad o mandato</h2>
        <MandateUpload vehicleId={v.id} fileId={v.sale_mandate_file_id} readOnly={readOnly} />
      </Card>
      <Card>
        <h2 className="mb-1 text-xl font-semibold">Consultar RUNT y SIMIT</h2>
        <p className="mb-3 text-sm text-niebla">Consulta manual en las páginas oficiales. Solo tú ves este bloque.</p>
        <RuntCheck plate={v.plate} />
      </Card>
      {!readOnly && (
        <Card>
          <h2 className="mb-3 text-xl font-semibold">Datos del vehículo</h2>
          <VehicleForm
            catalog={catalog}
            action={updateVehicle.bind(null, v.id)}
            submitLabel="Guardar cambios"
            defaults={{
              makeId: version?.catalog_lines.make_id, lineId: version?.catalog_lines.id, versionId: version?.id,
              plate: v.plate, modelYear: v.model_year, vehicleClass: v.vehicle_class, serviceType: v.service_type,
              color: v.color, mileageKm: v.mileage_km, priceCop: v.price_cop, allyCommissionPct: v.ally_commission_pct,
              locationZone: v.location_zone, description: v.description,
              negotiable: v.negotiable, acceptsTradein: v.accepts_tradein, financeable: v.financeable,
            }}
          />
        </Card>
      )}
    </div>
  );
}
