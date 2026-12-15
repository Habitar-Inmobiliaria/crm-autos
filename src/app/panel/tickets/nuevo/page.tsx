import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";
import { vehicleTitle, type CatalogJoin } from "@/lib/vehicles";
import { TICKET_DISCLAIMER } from "@/lib/tickets";
import { loadAssignees } from "../data";
import { NewTicketForm } from "./new-ticket-form";

export const metadata: Metadata = { title: "Crear ticket" };

export default async function Page({ searchParams }: { searchParams: Promise<{ vehiculo?: string; tipo?: string }> }) {
  const sp = await searchParams;
  const { supabase, active, user } = await requirePanelAccess();
  if (active.role === "solo_lectura") redirect("/panel/tickets");

  const [{ data: vehicles }, { data: leads }, assignees] = await Promise.all([
    supabase.from("vehicles")
      .select("id, plate, model_year, catalog_versions(name, is_generic, catalog_lines(name, catalog_makes(name)))")
      .eq("org_id", active.org_id).neq("status", "retirado").order("updated_at", { ascending: false }).limit(300),
    supabase.from("leads").select("id, vehicle_id, stage, contacts(full_name)")
      .eq("org_id", active.org_id).neq("stage", "perdido").order("updated_at", { ascending: false }).limit(200),
    loadAssignees(supabase, active.org_id),
  ]);

  const vehicleOptions = ((vehicles ?? []) as unknown as { id: string; plate: string; model_year: number; catalog_versions: CatalogJoin }[])
    .map((v) => ({ id: v.id, label: `${v.plate} · ${vehicleTitle(v.catalog_versions, v.model_year)}` }));
  const leadOptions = ((leads ?? []) as unknown as { id: string; vehicle_id: string | null; stage: string; contacts: { full_name: string | null } | null }[])
    .map((l) => ({ id: l.id, vehicleId: l.vehicle_id, label: `${l.contacts?.full_name || "Sin nombre"} (${l.stage})` }));

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[28px] leading-9 font-bold">Crear ticket</h1>
      <p className="text-sm text-grafito">{TICKET_DISCLAIMER}</p>
      <Card>
        {vehicleOptions.length === 0 ? (
          <p className="text-grafito">Primero agrega un vehículo al inventario: cada ticket va ligado a uno.</p>
        ) : (
          <NewTicketForm vehicles={vehicleOptions} leads={leadOptions} assignees={assignees} me={user.id}
            defaultVehicle={sp.vehiculo} defaultKind={sp.tipo} />
        )}
      </Card>
    </div>
  );
}
