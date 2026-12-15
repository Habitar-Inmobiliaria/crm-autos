import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink, Card } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";
import { vehicleTitle, type CatalogJoin } from "@/lib/vehicles";
import {
  isOverdue, OPEN_STATUSES, ticketKindLabels, ticketStatusLabels, todayBogota, type TicketKind, type TicketStatus,
} from "@/lib/tickets";

export const metadata: Metadata = { title: "Trámites" };

type Row = {
  id: string; code: string; kind: TicketKind; title: string; status: TicketStatus; due_on: string | null;
  assigned_to: string | null; updated_at: string;
  vehicles: { plate: string; model_year: number; catalog_versions: CatalogJoin } | null;
  ticket_items: { required: boolean; status: string }[];
};

const VIEWS = { abiertos: "Abiertos", mios: "Asignados a mí", vencidos: "Vencidos", cerrados: "Cerrados" } as const;
type View = keyof typeof VIEWS;

export default async function Page({ searchParams }: { searchParams: Promise<{ ver?: string; tipo?: string }> }) {
  const sp = await searchParams;
  const view: View = sp.ver && sp.ver in VIEWS ? (sp.ver as View) : "abiertos";
  const kind = sp.tipo && sp.tipo in ticketKindLabels ? (sp.tipo as TicketKind) : null;
  const { supabase, active, user } = await requirePanelAccess();
  const today = todayBogota();

  let q = supabase.from("tickets")
    .select("id, code, kind, title, status, due_on, assigned_to, updated_at, " +
      "vehicles(plate, model_year, catalog_versions(name, is_generic, catalog_lines(name, catalog_makes(name)))), " +
      "ticket_items(required, status)")
    .eq("org_id", active.org_id);
  q = view === "cerrados" ? q.in("status", ["resuelto", "cancelado"]) : q.in("status", OPEN_STATUSES);
  if (view === "mios") q = q.eq("assigned_to", user.id);
  if (view === "vencidos") q = q.lt("due_on", today);
  if (kind) q = q.eq("kind", kind);
  const { data, error } = await q.order(view === "cerrados" ? "updated_at" : "due_on", { ascending: view !== "cerrados", nullsFirst: false }).limit(200);
  if (error) throw error;
  const rows = (data ?? []) as unknown as Row[];
  const readOnly = active.role === "solo_lectura";

  const href = (v: View, k: TicketKind | null) => {
    const p = new URLSearchParams();
    if (v !== "abiertos") p.set("ver", v);
    if (k) p.set("tipo", k);
    const s = p.toString();
    return `/panel/tickets${s ? `?${s}` : ""}`;
  };
  const chip = (on: boolean) =>
    `inline-flex min-h-11 items-center rounded-full border px-3 text-sm ${on ? "border-asfalto bg-asfalto text-white" : "border-borde-fuerte bg-superficie"}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] leading-9 font-bold">Trámites <span className="text-niebla">({rows.length})</span></h1>
        {!readOnly && <ButtonLink href="/panel/tickets/nuevo">Crear ticket</ButtonLink>}
      </div>
      <nav aria-label="Vista" className="flex flex-wrap gap-2">
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <Link key={v} href={href(v, kind)} className={chip(v === view)} aria-current={v === view ? "page" : undefined}>{VIEWS[v]}</Link>
        ))}
      </nav>
      <nav aria-label="Tipo" className="flex flex-wrap gap-2">
        <Link href={href(view, null)} className={chip(!kind)}>Todos</Link>
        {(Object.keys(ticketKindLabels) as TicketKind[]).map((k) => (
          <Link key={k} href={href(view, k)} className={chip(k === kind)}>{ticketKindLabels[k]}</Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <Card>
          <p className="text-grafito">
            {view === "abiertos" && !kind
              ? "No hay trámites abiertos. Crea uno desde aquí o desde la ficha de un vehículo cuando arranque un traspaso o un peritaje."
              : "No hay tickets con este filtro."}
          </p>
        </Card>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((t) => {
            const required = t.ticket_items.filter((i) => i.required);
            const done = required.filter((i) => i.status === "hecho").length;
            const overdue = isOverdue(t.due_on, t.status, today);
            return (
              <li key={t.id}>
                <Link href={`/panel/tickets/${t.id}`}
                  className="flex flex-col gap-1 rounded-lg border border-borde bg-superficie p-3 hover:border-borde-fuerte sm:flex-row sm:items-center sm:gap-4">
                  <span className="shrink-0 font-mono text-sm text-niebla">{t.code}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{t.title}</span>
                    <span className="block truncate text-sm text-grafito">
                      {ticketKindLabels[t.kind]} · {t.vehicles ? `${vehicleTitle(t.vehicles.catalog_versions, t.vehicles.model_year)} · ${t.vehicles.plate}` : "Vehículo"}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-wrap items-center gap-2 text-sm">
                    {required.length > 0 && <span className="text-grafito">{done}/{required.length} requisitos</span>}
                    <span className="rounded-full bg-neutro-bg px-2 py-0.5">{ticketStatusLabels[t.status]}</span>
                    {t.due_on && (
                      <span className={overdue ? "font-semibold text-err-fg" : "text-grafito"}>
                        {overdue ? "Venció " : "Vence "}{t.due_on}
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
