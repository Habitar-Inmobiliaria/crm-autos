import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";
import { formatCop, vehicleTitle } from "@/lib/vehicles";
import { versionNames } from "../load";
import { OpenRequest } from "./open-request";

export const metadata: Metadata = { title: "Pedidos de la red" };

type Row = {
  request_id: string; requester_org_id: string; requester_name: string; requester_phone: string | null;
  summary: string; created_at: string; expires_at: string;
  vehicle_id: string; version_id: number | null; model_year: number; price_cop: number; viewed_at: string | null;
};

export default async function Page() {
  const { supabase, active } = await requirePanelAccess();
  const { data, error } = await supabase.rpc("request_matches_for_me", { p_org: active.org_id });
  if (error) throw error;
  const rows = (data ?? []) as Row[];
  const names = await versionNames(supabase, rows.map((r) => r.version_id));
  // Un bloque por pedido, con los carros míos que calzan.
  const byRequest = new Map<string, Row[]>();
  for (const r of rows) byRequest.set(r.request_id, [...(byRequest.get(r.request_id) ?? []), r]);

  return (
    <div className="flex flex-col gap-4">
      <Link href="/panel/leads" className="text-sm text-enlace underline">← Embudo</Link>
      <h1 className="text-[28px] leading-9 font-bold">Pedidos de la red que calzan con tu inventario</h1>
      {byRequest.size === 0 ? (
        <Card><p className="text-grafito">Por ahora ningún pedido de tus aliados calza con tus carros publicados en la red.</p></Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {[...byRequest.values()].map((group) => {
            const r = group[0];
            const titles = group.map((g) => `${vehicleTitle(names.get(g.version_id ?? -1) ?? null, g.model_year)} (${formatCop(g.price_cop)})`);
            return (
              <li key={r.request_id} className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4">
                <p className="font-semibold">{r.summary}</p>
                <p className="text-sm text-grafito">De {r.requester_name} · vence {new Date(r.expires_at).toLocaleDateString("es-CO")}</p>
                <p className="text-sm">Te calza: {titles.join("; ")}</p>
                <OpenRequest requestId={r.request_id} opened={!!r.viewed_at} phone={r.requester_phone}
                  message={`Hola, soy de ${active.org_name}. Vi tu pedido "${r.summary}" en la red y tengo: ${titles.join("; ")}.`} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
