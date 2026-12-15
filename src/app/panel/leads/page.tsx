import type { Metadata } from "next";
import Link from "next/link";
import { Alert, ButtonLink, Card } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";
import {
  daysSince, isOverdue, sourceLabels, stageLabels, stages, wantsSummary, type Source, type Stage, type Wants,
} from "@/lib/leads";
import { formatCop, vehicleTitle } from "@/lib/vehicles";
import { waLink } from "@/lib/whatsapp";
import { Kanban, type CardData } from "./kanban";
import { versionNames, type BoardRow } from "./load";
import { StageSelect } from "./stage-select";

export const metadata: Metadata = { title: "Leads" };

type Props = { searchParams: Promise<{ ver?: string; vista?: string; etapa?: string; suprimido?: string }> };

export default async function Page({ searchParams }: Props) {
  const { ver, vista, etapa, suprimido } = await searchParams;
  const closed = ver === "cerrados";
  const asList = closed || vista === "lista";
  const stageFilter = stages.includes(etapa as Stage) ? (etapa as Stage) : null;
  const { supabase, active } = await requirePanelAccess();

  let q = supabase.from("lead_board").select("*").eq("org_id", active.org_id);
  if (closed) q = q.in("stage", ["vendido", "perdido"]).order("stage_changed_at", { ascending: false }).limit(200);
  else q = q.not("stage", "in", "(vendido,perdido)").order("updated_at", { ascending: false }).limit(500);
  if (stageFilter && asList) q = q.eq("stage", stageFilter);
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

  const subtitle = (r: BoardRow) => {
    const title = r.vehicle_version_id ? vehicleTitle(names.get(r.vehicle_version_id) ?? null, r.vehicle_year ?? undefined) : null;
    if (title) return `${title}${r.vehicle_price_cop ? ` · ${formatCop(r.vehicle_price_cop)}` : ""}${r.vehicle_from_network ? " · de la red" : ""}`;
    return r.wants ? `Busca: ${wantsSummary(r.wants as Wants)}` : "Sin carro definido";
  };
  const followUp = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("es-CO", { day: "numeric", month: "short" }) : "");
  const cards: CardData[] = rows.map((r) => ({
    id: r.id, stage: r.stage as Stage, name: r.contact_name || r.contact_phone || "Sin nombre", subtitle: subtitle(r),
    meta: [sourceLabels[r.source as Source] ?? r.source, `${daysSince(r.stage_changed_at)} d en la etapa`,
      ...(r.next_action_at ? [`seguimiento ${followUp(r.next_action_at)}`] : [])],
    late: isOverdue(r.next_action_at), matches: matchCount.get(r.id) ?? 0, hasConsent: r.has_consent, phone: r.contact_phone,
  }));

  const tab = (href: string, label: string, current: boolean) => (
    <Link href={href} aria-current={current ? "page" : undefined}
      className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm font-semibold ${current ? "bg-asfalto text-white" : "border border-borde-fuerte bg-superficie"}`}>
      {label}
    </Link>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] leading-9 font-bold">Leads <span className="text-niebla">({rows.length})</span></h1>
        {!readOnly && <ButtonLink href="/panel/leads/nuevo">Registrar lead</ButtonLink>}
      </div>
      <nav className="flex flex-wrap gap-2" aria-label="Vistas">
        {tab("/panel/leads", "Kanban", !closed && !asList)}
        {tab("/panel/leads?vista=lista", "Lista", !closed && asList)}
        {tab("/panel/leads?ver=cerrados", "Cerrados", closed)}
      </nav>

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

      {asList && !closed && (
        <nav className="flex flex-wrap gap-2 text-sm" aria-label="Filtrar por etapa">
          <Link href="/panel/leads?vista=lista" className={`rounded-full border px-3 py-1.5 ${!stageFilter ? "border-asfalto bg-asfalto text-white" : "border-borde"}`}>Todas</Link>
          {stages.filter((s) => s !== "vendido" && s !== "perdido").map((s) => (
            <Link key={s} href={`/panel/leads?vista=lista&etapa=${s}`}
              className={`rounded-full border px-3 py-1.5 ${stageFilter === s ? "border-asfalto bg-asfalto text-white" : "border-borde"}`}>{stageLabels[s]}</Link>
          ))}
        </nav>
      )}

      {rows.length === 0 && asList ? (
        <Card>
          <p className="text-grafito">
            {closed ? "Aún no hay leads cerrados." : stageFilter ? "No hay leads en esta etapa."
              : "Cuando alguien te escriba por WhatsApp preguntando por un carro, regístralo aquí en dos toques."}
          </p>
        </Card>
      ) : asList ? (
        <div className="overflow-x-auto rounded-lg border border-borde bg-superficie">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-borde text-xs text-niebla">
              <tr>
                <th className="p-3 font-semibold">Cliente</th><th className="p-3 font-semibold">Etapa</th>
                <th className="p-3 font-semibold">Carro o búsqueda</th><th className="p-3 font-semibold">Origen</th>
                <th className="p-3 font-semibold">En la etapa</th><th className="p-3 font-semibold">Seguimiento</th>
                <th className="p-3 font-semibold">Datos</th><th className="p-3"><span className="sr-only">WhatsApp</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {rows.map((r) => {
                const late = isOverdue(r.next_action_at);
                return (
                  <tr key={r.id}>
                    <td className="p-3"><Link href={`/panel/leads/${r.id}`} className="font-semibold hover:underline">{r.contact_name || r.contact_phone || "Sin nombre"}</Link></td>
                    <td className="p-3">{closed ? stageLabels[r.stage as Stage] : <StageSelect id={r.id} stage={r.stage as Stage} readOnly={readOnly} />}</td>
                    <td className="p-3">
                      {subtitle(r)}
                      {(matchCount.get(r.id) ?? 0) > 0 && <span className="ml-2 rounded-full bg-ok-bg px-2 py-0.5 text-xs font-semibold text-ok-fg">{matchCount.get(r.id)} coinciden</span>}
                    </td>
                    <td className="p-3">{sourceLabels[r.source as Source] ?? r.source}</td>
                    <td className="p-3">{daysSince(r.stage_changed_at)} d</td>
                    <td className={`p-3 ${late ? "font-semibold text-err-fg" : ""}`}>{followUp(r.next_action_at) || "—"}</td>
                    <td className="p-3">{r.can_market ? "Acepta ofertas" : r.has_consent ? "Autorizó" : <span className="text-dec-fg">Sin autorización</span>}</td>
                    <td className="p-3">
                      {r.contact_phone && (
                        <a href={waLink("", r.contact_phone)} target="_blank" rel="noopener noreferrer" aria-label={`Escribir a ${r.contact_name ?? "cliente"} por WhatsApp`}
                          className="inline-flex min-h-11 items-center rounded-md bg-whatsapp px-3 font-semibold text-white">WA</a>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          {rows.length === 0 && (
            <p className="text-sm text-grafito">Aún no hay leads. Cuando alguien te escriba por un carro, usa “Registrar lead” y aparecerá en Nuevo.</p>
          )}
          <Kanban key={cards.map((c) => c.id + c.stage).join()} cards={cards} readOnly={readOnly} />
        </>
      )}
    </div>
  );
}
