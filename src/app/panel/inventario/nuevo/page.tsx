import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";
import { loadCatalog } from "@/lib/catalog";
import { VehicleForm } from "../vehicle-form";
import { createVehicle } from "../actions";

export const metadata: Metadata = { title: "Agregar vehículo" };

export default async function Page() {
  const { supabase, active } = await requirePanelAccess();
  if (active.role === "solo_lectura") redirect("/panel/inventario");
  const catalog = await loadCatalog(supabase);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[28px] leading-9 font-bold">Agregar vehículo</h1>
      <p className="text-grafito">Se guarda como borrador privado. Después subes las fotos y el mandato.</p>
      <Card><VehicleForm catalog={catalog} action={createVehicle} submitLabel="Guardar y subir fotos" /></Card>
    </div>
  );
}
