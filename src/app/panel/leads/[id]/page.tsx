import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui";
import { appUrl } from "@/config/brand";
import { requirePanelAccess } from "@/lib/gate";
import { sourceLabels, stageLabels, stages, wantsSummary, type Source, type Stage, type Wants } from "@/lib/leads";
import { formatCop, vehicleTitle } from "@/lib/vehicles";
import { waLink } from "@/lib/whatsapp";
import { versionNames } from "../load";
import { ConsentPanel, NoteForm, StageForm, SuppressForm } from "./lead-forms";
import { PublishRequestButton } from "./matches";
import { AppointmentActions, AppointmentForm, ContactEmailForm, EmailComposer, WhatsappComposer } from "./comms";
import { apptStatusLabels, statusLabels } from "@/lib/integrations/messages";

export const metadata: Metadata = { title: "Lead" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ etapa?: string }> };

type LeadRow = {
  id: string; org_id: string; contact_id: string; vehicle_id: string | null; stage: Stage; wants: Wants | null;
  next_action_at: string | null; lost_reason: string | null; created_at: string; anonymized_at: string | null;
  financing_entity: string | null; financing_status: string | null; financing_amount_cop: number | null; sold_price_cop: number | null;
  contacts: { full_name: string | null; phone_e164: string | null; email: string | null; source: string } | null;
};

const activityLabels: Record<string, string> = { nota: "Nota", llamada: "Llamada", cita: "Cita", tarea: "Tarea", cambio_etapa: "Etapa", whatsapp: "WhatsApp", correo: "Correo" };

export default async function Page({ params, searchParams }: Props) {
  const { id } = await params;
  const { etapa } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, active } = await requirePanelAccess();

  const { data: lead } = await supabase.from("leads")
    .select("id, org_id, contact_id, vehicle_id, stage, wants, next_action_at, lost_reason, created_at, anonymized_at, " +
      "financing_entity, financing_status, financing_amount_cop, sold_price_cop, contacts(full_name, phone_e164, email, source)")
    .eq("id", id).maybeSingle<LeadRow>();
  if (!lead || lead.anonymized_at || lead.org_id !== active.org_id) notFound();

  const [consentsRes, actsRes, noticeRes, ownRes, netRes] = await Promise.all([
    supabase.from("data_consents").select("purposes, channel, granted_at").eq("contact_id", lead.contact_id)
      .is("revoked_at", null).order("granted_at", { ascending: false }),
    supabase.from("lead_activities").select("id, kind, body, created_at, users(full_name)").eq("lead_id", id)
      .order("created_at", { ascending: false }).limit(100),
    supabase.from("current_legal_documents").select("id").eq("kind", "aviso_privacidad").maybeSingle(),
    lead.vehicle_id ? supabase.from("vehicles").select("id, model_year, price_cop, version_id, plate").eq("id", lead.vehicle_id).maybeSingle() : null,
    lead.vehicle_id ? supabase.from("network_vehicles").select("id, model_year, price_cop, version_id, org_name").eq("id", lead.vehicle_id).maybeSingle() : null,
  ]);
  const [apptRes, msgRes, tplRes, integRes] = await Promise.all([
    supabase.from("appointments").select("id, starts_at, ends_at, place, notes, status, google_event_id").eq("lead_id", id)
      .order("starts_at", { ascending: false }).limit(20),
    supabase.from("contact_messages").select("id, channel, kind, direction, subject, body, status, error, created_at, sent_by_name")
      .eq("contact_id", lead.contact_id).order("created_at", { ascending: false }).limit(50),
    supabase.from("whatsapp_templates").select("name, language, category, body, param_count").eq("status", "APPROVED").order("name"),
    supabase.rpc("my_integrations", { p_org: active.org_id }).maybeSingle<{ google_email: string | null; wa_display_phone: string | null; wa_disabled: boolean | null }>(),
  ]);
  type Appt = { id: string; starts_at: string; ends_at: string; place: string | null; notes: string | null; status: string; google_event_id: string | null };
  type Msg = { id: string; channel: string; kind: string; direction: string; subject: string | null; body: string | null;
    status: string; error: string | null; created_at: string; sent_by_name: string | null };
  const appts = (apptRes.data ?? []) as Appt[];
  const msgs = (msgRes.data ?? []) as Msg[];
  const templates = (tplRes.data ?? []) as { name: string; language: string; category: string; body: string; param_count: number }[];
  const integ = integRes.data;
  const waOn = !!integ?.wa_display_phone && !integ.wa_disabled;
  const lastIn = msgs.find((m) => m.channel === "whatsapp" && m.direction === "entrante");
  const windowOpenUntil = lastIn ? new Date(new Date(lastIn.created_at).getTime() + 24 * 3600_000).toISOString() : null;
  const consents = (consentsRes.data ?? []) as { purposes: string[]; channel: string; granted_at: string }[];
  const acts = (actsRes.data ?? []) as unknown as { id: string; kind: string; body: string | null; created_at: string; users: { full_name: string } | null }[];
  const own = ownRes?.data as { id: string; model_year: number; price_cop: number; version_id: number | null; plate: string } | null;
  const net = netRes?.data as { id: string; model_year: number; price_cop: number; version_id: number | null; org_name: string } | null;
  const veh = own ?? net;
  const searching = lead.stage === "buscando" && !!lead.wants;
  type Match = { vehicle_id: string; org_id: string; org_name: string; is_own: boolean; version_id: number | null;
    model_year: number; price_cop: number; ally_commission_pct: number | null; ally_commission_fixed_cop: number | null };
  const [matchRes, reqRes, alliesRes] = searching
    ? await Promise.all([
        supabase.rpc("lead_matches", { p_lead: id }),
        supabase.from("lead_request_views").select("request_id, summary, expires_at, viewed_at, viewer_name").eq("lead_id", id),
        supabase.from("network_allies").select("org_id, phone"),
      ])
    : [null, null, null];
  const matches = (matchRes?.data ?? []) as Match[];
  const reqViews = (reqRes?.data ?? []) as { request_id: string; summary: string; expires_at: string; viewed_at: string | null; viewer_name: string | null }[];
  const liveRequest = reqViews.find((r) => new Date(r.expires_at) > new Date());
  const allyPhone = new Map(((alliesRes?.data ?? []) as { org_id: string; phone: string }[]).map((a) => [a.org_id, a.phone]));
  const names = await versionNames(supabase, [veh?.version_id ?? null, ...matches.map((m) => m.version_id)]);
  const purposes = new Set(consents.flatMap((c) => c.purposes));
  const readOnly = active.role === "solo_lectura";
  const c = lead.contacts;
  const initial = stages.includes(etapa as Stage) ? (etapa as Stage) : lead.stage;

  return (
    <div className="flex flex-col gap-4">
      <Link href="/panel/leads" className="text-sm text-enlace underline">← Embudo</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[28px] leading-9 font-bold">{c?.full_name || c?.phone_e164 || "Lead"}</h1>
          <p className="text-sm text-grafito">
            {stageLabels[lead.stage]} · llegó por {sourceLabels[c?.source as Source] ?? c?.source} el{" "}
            {new Date(lead.created_at).toLocaleDateString("es-CO")}
            {c?.phone_e164 && <> · {c.phone_e164}</>}
            {" · "}<Link className="text-enlace underline" href={`/panel/contactos/${lead.contact_id}`}>Ver contacto y comunicaciones</Link>
          </p>
        </div>
        {c?.phone_e164 && (
          <a href={waLink("", c.phone_e164)} target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-md bg-whatsapp px-4 font-semibold text-white">Escribir por WhatsApp</a>
        )}
      </div>

      <Card>
        <h2 className="mb-2 text-lg font-semibold">Carro</h2>
        {veh ? (
          <p className="text-grafito">
            {own ? <Link className="text-enlace underline" href={`/panel/inventario/${own.id}`}>
              {vehicleTitle(names.get(own.version_id ?? -1) ?? null, own.model_year)}</Link>
              : vehicleTitle(names.get(veh.version_id ?? -1) ?? null, veh.model_year)}
            {" · "}{formatCop(veh.price_cop)}
            {net && !own && <> · de {net.org_name} (red). Si cierras con este carro, formaliza la co-venta antes de dar datos del cliente.</>}
          </p>
        ) : lead.wants ? (
          <p className="text-grafito">Busca: {wantsSummary(lead.wants)}</p>
        ) : (
          <p className="text-niebla">Sin carro definido. Si no lo tienes, pásalo a Buscándole carro y anota qué busca.</p>
        )}
      </Card>

      {searching && (
        <Card>
          <h2 className="mb-1 text-lg font-semibold">Coincidencias ({matches.length})</h2>
          <p className="mb-3 text-sm text-grafito">Carros disponibles que calzan con: {wantsSummary(lead.wants)}.</p>
          {matches.length > 0 && (
            <ul className="mb-4 flex flex-col gap-2">
              {matches.map((m) => {
                const t = vehicleTitle(names.get(m.version_id ?? -1) ?? null, m.model_year);
                const commission = m.ally_commission_pct != null ? `${m.ally_commission_pct} % de comisión`
                  : m.ally_commission_fixed_cop != null ? `${formatCop(m.ally_commission_fixed_cop)} de comisión` : null;
                const phone = allyPhone.get(m.org_id);
                return (
                  <li key={m.vehicle_id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-borde p-3 text-sm">
                    <span>
                      {m.is_own ? <Link className="text-enlace underline" href={`/panel/inventario/${m.vehicle_id}`}>{t}</Link> : t}
                      {" · "}{formatCop(m.price_cop)} · {m.is_own ? "tu inventario" : m.org_name}{commission && ` · ${commission}`}
                    </span>
                    {!m.is_own && phone && (
                      <a href={waLink(`Hola, soy de ${active.org_name}. Tengo un cliente para el ${t} de ${formatCop(m.price_cop)} que tienes en la red.`, phone)}
                        target="_blank" rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center rounded-md bg-whatsapp px-3 font-semibold text-white">Escribir al aliado</a>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {liveRequest ? (
            <div className="text-sm text-grafito">
              <p>Pedido publicado en la red: “{liveRequest.summary}” (vence {new Date(liveRequest.expires_at).toLocaleDateString("es-CO")}).</p>
              {reqViews.filter((r) => r.request_id === liveRequest.request_id && r.viewed_at).map((r) => (
                <p key={r.viewer_name}>Lo abrió {r.viewer_name ?? "un aliado"} el {new Date(r.viewed_at!).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}.</p>
              ))}
            </div>
          ) : !readOnly && <PublishRequestButton leadId={lead.id} published={false} />}
        </Card>
      )}

      <Card>
        <h2 id="etapa" className="mb-3 text-lg font-semibold">Etapa</h2>
        <StageForm id={lead.id} stage={lead.stage} initial={initial} wants={lead.wants} nextActionAt={lead.next_action_at}
          financing={{ entity: lead.financing_entity, status: lead.financing_status, amount: lead.financing_amount_cop }}
          soldPrice={lead.sold_price_cop} canFinance={purposes.has("compartir_con_financiera")} readOnly={readOnly} />
      </Card>

      <Card>
        <h2 className="mb-3 text-lg font-semibold">Autorización de datos</h2>
        <ConsentPanel leadId={lead.id} contactId={lead.contact_id} phone={c?.phone_e164 ?? null} orgName={active.org_name}
          policyUrl={`${appUrl}/legal/aviso_privacidad`} hasNotice={!!noticeRes.data} active={consents} readOnly={readOnly} />
      </Card>

      <Card>
        <h2 className="mb-3 text-lg font-semibold">Citas</h2>
        {appts.length > 0 && (
          <ul className="mb-4 flex flex-col gap-2 text-sm">
            {appts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-borde p-3">
                <span>
                  {new Date(a.starts_at).toLocaleString("es-CO", { dateStyle: "full", timeStyle: "short", timeZone: "America/Bogota" })}
                  {a.place && <> · {a.place}</>} · {apptStatusLabels[a.status] ?? a.status}{a.google_event_id && " · en Google Calendar"}
                  {a.notes && <span className="block text-grafito">{a.notes}</span>}
                </span>
                {!readOnly && a.status === "programada" && <AppointmentActions leadId={lead.id} apptId={a.id} />}
              </li>
            ))}
          </ul>
        )}
        {!readOnly && <AppointmentForm leadId={lead.id} googleEmail={integ?.google_email ?? null}
          canMoveStage={["nuevo", "contactado", "buscando"].includes(lead.stage)} />}
      </Card>

      <Card>
        <h2 className="mb-3 text-lg font-semibold">Mensajes</h2>
        {!purposes.has("gestion_venta") && (
          <p className="mb-3 text-sm text-grafito">Sin autorización de datos solo puedes responder por WhatsApp dentro de las 24 horas siguientes a que el cliente te escriba.</p>
        )}
        {!readOnly && (
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 font-semibold">WhatsApp</h3>
              {waOn ? <WhatsappComposer leadId={lead.id} windowOpenUntil={windowOpenUntil} templates={templates} />
                : <p className="text-sm text-niebla">Tu empresa aún no conecta la API de WhatsApp. Mientras tanto usa el botón “Escribir por WhatsApp”.</p>}
            </div>
            <div>
              <h3 className="mb-2 font-semibold">Correo</h3>
              {c?.email ? <><p className="mb-2 text-sm text-grafito">Para {c.email}</p><EmailComposer leadId={lead.id} /></>
                : <ContactEmailForm leadId={lead.id} contactId={lead.contact_id} />}
            </div>
          </div>
        )}
        {msgs.length > 0 && (
          <ol className="mt-5 flex flex-col gap-2">
            {msgs.map((m) => (
              <li key={m.id} className={`max-w-[85%] rounded-lg p-3 text-sm ${m.direction === "entrante" ? "self-start bg-fondo" : "self-end bg-info-bg"}`}>
                <p className="text-xs text-niebla">
                  {m.channel === "email" ? "Correo" : "WhatsApp"}{m.kind === "comercial" && " · comercial"} ·{" "}
                  {new Date(m.created_at).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" })}
                  {m.direction === "saliente" && <> · {statusLabels[m.status] ?? m.status}{m.sent_by_name && ` · ${m.sent_by_name}`}</>}
                </p>
                {m.subject && <p className="font-semibold">{m.subject}</p>}
                <p className="whitespace-pre-wrap">{m.body}</p>
                {m.error && <p className="text-xs text-err-fg">{m.error}</p>}
              </li>
            ))}
          </ol>
        )}
      </Card>

      <Card>
        <h2 className="mb-3 text-lg font-semibold">Bitácora</h2>
        {!readOnly && <NoteForm id={lead.id} />}
        <ol className="mt-4 flex flex-col gap-3">
          {acts.map((a) => (
            <li key={a.id} className="border-l-2 border-borde pl-3 text-sm">
              <p className="text-xs text-niebla">
                {activityLabels[a.kind] ?? a.kind} · {new Date(a.created_at).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })}
                {a.users?.full_name && <> · {a.users.full_name}</>}
              </p>
              <p className="whitespace-pre-wrap">
                {a.kind === "cambio_etapa" ? (a.body ?? "").split(" → ").map((s) => stageLabels[s as Stage] ?? s).join(" → ") : a.body}
              </p>
            </li>
          ))}
        </ol>
      </Card>

      {!readOnly && (
        <details className="rounded-lg border border-err-borde bg-superficie p-5">
          <summary className="cursor-pointer font-semibold text-err-fg">El cliente pidió borrar sus datos</summary>
          <div className="mt-3"><SuppressForm contactId={lead.contact_id} /></div>
        </details>
      )}
    </div>
  );
}
