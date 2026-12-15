import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, Card } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";
import { vehicleTitle, type CatalogJoin } from "@/lib/vehicles";
import {
  isOverdue, itemStatusLabels, PERITAJE_DISCLAIMER, ticketKindLabels, ticketStatusLabels, TICKET_DISCLAIMER,
  type ItemStatus, type TicketKind, type TicketStatus,
} from "@/lib/tickets";
import { loadAssignees } from "../data";
import { TicketControls } from "./ticket-controls";
import { ItemRow, AddItem } from "./items";
import { CommentForm } from "./comment-form";

export const metadata: Metadata = { title: "Ticket" };

type Ticket = {
  id: string; code: string; kind: TicketKind; title: string; status: TicketStatus; due_on: string | null;
  assigned_to: string | null; third_party_kind: string | null; third_party_name: string | null; close_note: string | null;
  closed_at: string | null; docs_retain_until: string | null; created_at: string; lead_id: string | null; co_sale_id: string | null;
  vehicles: { id: string; plate: string; model_year: number; catalog_versions: CatalogJoin } | null;
  leads: { contacts: { full_name: string | null } | null } | null;
  ticket_items: { id: string; sort_order: number; label: string; hint: string | null; required: boolean; needs_file: boolean;
    status: ItemStatus; file_id: string | null; note: string | null; done_at: string | null }[];
};
type Event = { id: number; event: string; body: string | null; payload: Record<string, unknown>; redacted_at: string | null;
  created_at: string; actor_user_id: string | null };

const fmt = new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", dateStyle: "medium", timeStyle: "short" });

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, active } = await requirePanelAccess();

  const { data } = await supabase.from("tickets")
    .select("*, vehicles(id, plate, model_year, catalog_versions(name, is_generic, catalog_lines(name, catalog_makes(name)))), " +
      "leads(contacts(full_name)), ticket_items(id, sort_order, label, hint, required, needs_file, status, file_id, note, done_at)")
    .eq("id", id).maybeSingle();
  if (!data) notFound();
  const t = data as unknown as Ticket;
  const [{ data: ev }, assignees] = await Promise.all([
    supabase.from("ticket_events").select("id, event, body, payload, redacted_at, created_at, actor_user_id")
      .eq("ticket_id", id).order("id", { ascending: false }).limit(200),
    loadAssignees(supabase, active.org_id),
  ]);
  const events = (ev ?? []) as Event[];
  const names = new Map(assignees.map((a) => [a.id, a.name]));
  const items = [...t.ticket_items].sort((a, b) => a.sort_order - b.sort_order);
  const required = items.filter((i) => i.required);
  const missing = required.filter((i) => i.status !== "hecho").length + items.filter((i) => i.needs_file && i.status === "hecho" && !i.file_id).length;
  const readOnly = active.role === "solo_lectura";
  const closed = t.status === "resuelto" || t.status === "cancelado";
  const uploadPurpose = t.kind === "peritaje" ? "peritaje" : "documento_tramite";

  return (
    <div className="flex flex-col gap-4">
      <Link href="/panel/tickets" className="text-sm text-enlace">← Trámites</Link>
      <div>
        <p className="font-mono text-sm text-niebla">{t.code} · {ticketKindLabels[t.kind]}</p>
        <h1 className="text-[28px] leading-9 font-bold">{t.title}</h1>
        {t.vehicles && (
          <p className="text-sm text-grafito">
            <Link className="text-enlace underline" href={`/panel/inventario/${t.vehicles.id}`}>
              {vehicleTitle(t.vehicles.catalog_versions, t.vehicles.model_year)} · {t.vehicles.plate}
            </Link>
            {t.leads && <> · Lead: {t.leads.contacts?.full_name || "Sin nombre"}</>}
          </p>
        )}
      </div>

      <Alert tone="info">{TICKET_DISCLAIMER}</Alert>
      {t.kind === "peritaje" && <Alert tone="aviso">{PERITAJE_DISCLAIMER}</Alert>}
      {isOverdue(t.due_on, t.status) && <Alert tone="error">Este ticket venció el {t.due_on}.</Alert>}
      {closed && (
        <Alert tone={t.status === "resuelto" ? "ok" : "aviso"}>
          {ticketStatusLabels[t.status]}{t.closed_at && ` el ${fmt.format(new Date(t.closed_at))}`}.
          {t.close_note && <> Nota: {t.close_note}</>}
          {t.docs_retain_until && <> Los soportes se conservan hasta {t.docs_retain_until}.</>}
        </Alert>
      )}

      <Card>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-semibold">Requisitos</h2>
          {required.length > 0 && (
            <p className="text-sm text-grafito">
              {required.length - required.filter((i) => i.status !== "hecho").length} de {required.length} obligatorios listos
            </p>
          )}
        </div>
        {items.length === 0 ? (
          <p className="text-sm text-grafito">Este ticket no tiene lista. Agrega los pasos que necesites.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-borde">
            {items.map((i) => (
              <ItemRow key={i.id} ticketId={t.id} item={i} purpose={uploadPurpose}
                readOnly={readOnly || closed} statusLabels={itemStatusLabels} />
            ))}
          </ul>
        )}
        {!readOnly && !closed && <AddItem ticketId={t.id} />}
      </Card>

      <Card>
        <h2 className="mb-3 text-xl font-semibold">Estado y responsables</h2>
        <TicketControls
          ticketId={t.id} readOnly={readOnly} missing={missing} kind={t.kind} assignees={assignees}
          defaults={{
            status: t.status, assignedTo: t.assigned_to ?? "", dueOn: t.due_on ?? "",
            thirdPartyKind: t.third_party_kind ?? "", thirdPartyName: t.third_party_name ?? "", closeNote: t.close_note ?? "",
          }}
        />
      </Card>

      <Card>
        <h2 className="mb-3 text-xl font-semibold">Comentarios y bitácora</h2>
        {!readOnly && <CommentForm ticketId={t.id} />}
        <ol className="mt-4 flex flex-col gap-3">
          {events.map((e) => (
            <li key={e.id} className="text-sm">
              <p className="text-niebla">
                {fmt.format(new Date(e.created_at))} · {e.actor_user_id ? names.get(e.actor_user_id) ?? "Miembro del equipo" : "Sistema"}
              </p>
              <p className="text-asfalto">{describe(e)}</p>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );

  function describe(e: Event): string {
    const p = e.payload ?? {};
    switch (e.event) {
      case "creado": return "Creó el ticket.";
      case "estado": return `Cambió el estado de «${ticketStatusLabels[p.from as TicketStatus] ?? p.from}» a «${ticketStatusLabels[p.to as TicketStatus] ?? p.to}».`;
      case "asignado": return p.to ? `Asignó a ${names.get(String(p.to)) ?? "otra persona"}.` : "Quitó el responsable.";
      case "item": return `«${p.label}»: ${itemStatusLabels[p.status as ItemStatus] ?? p.status}${p.file_id ? " (con soporte)" : ""}.`;
      case "comentario": return e.redacted_at ? "Comentario suprimido a solicitud del titular de los datos." : e.body ?? "";
      default: return e.event;
    }
  }
}
