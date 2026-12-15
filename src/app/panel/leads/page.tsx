import type { Metadata } from "next";
import Link from "next/link";
import { Alert, ButtonLink, Card } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";
import {
  daysSince, isOverdue, openStages, sourceLabels, stageLabels, wantsSummary, type Source, type Stage, type Wants,
} from "@/lib/leads";
import { formatCop, vehicleTitle } from "@/lib/vehicles";
import { waLink } from "@/lib/whatsapp";
import { versionNames, type BoardRow } from "./load";
import { StageSelect } from "./stage-select";

export const metadata: Metadata = { title: "Leads" };

type Props = { searchParams: Promise<{ ver?: string; suprimido?: string }> };

export default async function Page({ searchParams }: Props) {
  const { ver, suprimido } = await searchParams;
  const closed = ver === "cerrados";
  const { supabase, active } = await requirePanelAccess();
  let q = supabase.from("lead_board").select("*").eq("org_id", active.org_id);
  q = closed ? q.in("stage", ["vendido", "perdido"]).order("stage_changed_at", { ascending: false }).limit(100)
             : q.not("stage", "in", "(vendido,perdido)").order("updated_at", { ascending: false }).limit(500);
  const { data, error } = await q;
  if (error) throw error;
  const rows = (data ?? []) as BoardRow[];
  const [names, countsRes, reqRes] = await Promise.all([
    versionNames(supabase, rows.map((r) => r.vehicle_version_id)),
    closed ? null : supabase.rpc("lead_match_counts", { p_org: active.org_id }),
    closed ? null : supabase.rpc("request_matches_for_me", { p_org: active.org_id }),
  ]);
  const matchCount = new Map(((countsRes?.data ?? []) as { lead_id: string; matches: number }[]).map((c) => [c.lead_id, Number(c.matches)]));
  const pendingRequests = new Set(((reqRes?.data ?? []) as { request_id: string; viewed_at: string | null }[])
    .filter((r) => !r.viewed_at).map((r) => r.request_id)).size;
  const readOnly = active.role === "solo_lectura";
  const overdue = rows.filter((r) => isOverdue(r.next_action_at)).length;
  const noConsent = rows.filter((r) => !r.has_consent).length;

  const card = (r: BoardRow) => {
    const title = r.vehicle_version_id ? vehicleTitle(names.get(r.vehicle_version_id) ?? null, r.vehicle_year ?? undefined) : null;
    const late = isOverdue(r.next_action_at);
    return (
      <li key={r.id} className={`flex flex-col gap-2 rounded-lg border bg-superficie p-3 ${late ? "border-err-borde" : "border-borde"}`}>
        <Link href={`/panel/leads/${r.id}`} className="font-semibold hover:underline">
          {r.contact_name || r.contact_phone || "Sin nombre"}
        </Link>
        <p className="text-sm text-grafito">
          {title ? <>{title}{r.vehicle_price_cop ? ` · ${formatCop(r.vehicle_price_cop)}` : ""}{r.vehicle_from_network && " · de la red"}</>
            : r.wants ? `Busca: ${wantsSummary(r.wants as Wants)}` : "Sin carro definido"}
        </p>
        <p className="flex flex-wrap gap-x-2 text-xs text-niebla">
          <span>{sourceLabels[r.source as Source] ?? r.source}</span>
          <span>· {daysSince(r.stage_changed_at)} d en la etapa</span>
          {r.next_action_at && (
            <span className={late ? "font-semibold text-err-fg" : ""}>
              · seguimiento {new Date(r.next_action_at).toLocaleDateString("es-CO", { day: "numeric", month: "short" })}
            </span>
          )}
        </p>
        {(matchCount.get(r.id) ?? 0) > 0 && (
          <Link href={`/panel/leads/${r.id}`} className="self-start rounded-full bg-ok-bg px-2 py-0.5 text-xs font-semibold text-ok-fg">
            {matchCount.get(r.id)} {matchCount.get(r.id) === 1 ? "carro coincide" : "carros coinciden"}
          </Link>
        )}
        {!r.has_consent && <p className="text-xs font-medium text-dec-fg">Sin autorización de datos</p>}
        {!closed && (
          <div className="flex items-start gap-2">
            <div className="flex-1"><StageSelect id={r.id} stage={r.stage as Stage} readOnly={readOnly} /></div>
            {r.contact_phone && (
              <a href={waLink("", r.contact_phone)} target="_blank" rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center rounded-md bg-whatsapp px-3 text-sm font-semibold text-white"
                aria-label={`Escribir a ${r.contact_name ?? "cliente"} por WhatsApp`}>WA</a>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] leading-9 font-bold">Leads <span className="text-niebla">({rows.length})</span></h1>
        <div className="flex gap-2">
          <ButtonLink variant="secondary" href={closed ? "/panel/leads" : "/panel/leads?ver=cerrados"}>
            {closed ? "Ver embudo" : "Ver cerrados"}
          </ButtonLink>
          {!readOnly && <ButtonLink href="/panel/leads/nuevo">Registrar lead</ButtonLink>}
        </div>
      </div>

      {pendingRequests > 0 && (
        <Alert tone="info">
          {pendingRequests === 1 ? "Un pedido de la red calza" : `${pendingRequests} pedidos de la red calzan`} con tu inventario.{" "}
          <Link href="/panel/leads/pedidos" className="font-semibold underline">Ver pedidos</Link>
        </Alert>
      )}
      {suprimido && <Alert tone="ok">Datos suprimidos. Quedó constancia de la solicitud del titular.</Alert>}
      {!closed && (overdue > 0 || noConsent > 0) && (
        <Alert tone="aviso">
          {overdue > 0 && <>{overdue} con seguimiento vencido. </>}
          {noConsent > 0 && <>{noConsent} sin autorización de datos: puedes responderles, pero no enviarles ofertas.</>}
        </Alert>
      )}

      {rows.length === 0 ? (
        <Card>
          <p className="text-grafito">
            {closed ? "Aún no hay leads cerrados." : "Cuando alguien te escriba por WhatsApp preguntando por un carro, regístralo aquí en dos toques."}
          </p>
        </Card>
      ) : closed ? (
        <ul className="grid gap-3 sm:grid-cols-2">{rows.map(card)}</ul>
      ) : (
        <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-4" role="list" aria-label="Embudo de leads">
          {openStages.map((s) => {
            const col = rows.filter((r) => r.stage === s);
            return (
              <section key={s} role="listitem" aria-labelledby={`col-${s}`}
                className="flex w-[85%] shrink-0 snap-start flex-col gap-2 rounded-lg bg-fondo p-2 sm:w-72">
                <h2 id={`col-${s}`} className="flex items-center justify-between px-1 text-sm font-semibold">
                  {stageLabels[s]} <span className="text-niebla">{col.length}</span>
                </h2>
                <ul className="flex flex-col gap-2">{col.map(card)}</ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
