import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/components/ui";
import { appUrl } from "@/config/brand";
import { requirePanelAccess } from "@/lib/gate";
import { sourceLabels, stageLabels, type Source, type Stage } from "@/lib/leads";
import { waLink } from "@/lib/whatsapp";
import { ConsentPanel, SuppressForm } from "../../leads/[id]/lead-forms";
import { CommunicationForm, EditContactForm, NewLeadButton } from "../contact-forms";

export const metadata: Metadata = { title: "Contacto" };

type Props = { params: Promise<{ id: string }> };

const channelLabels: Record<string, string> = {
  whatsapp: "WhatsApp", llamada: "Llamada", presencial: "En persona", email: "Correo", sms: "SMS", web: "Web",
};
const kindLabels: Record<string, string> = {
  servicio: "Respuesta o seguimiento", comercial: "Oferta", transaccional: "Trámite", solicitada_por_titular: "Del cliente",
};
const activityLabels: Record<string, string> = { nota: "Nota", llamada: "Llamada", cita: "Cita", tarea: "Tarea", cambio_etapa: "Etapa" };

type Event = { at: string; title: string; body: string | null; href?: string };

export default async function Page({ params }: Props) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, active } = await requirePanelAccess();
  const { data: c } = await supabase.from("contact_directory").select("*").eq("id", id).maybeSingle<{
    id: string; org_id: string; full_name: string | null; phone_e164: string | null; email: string | null; source: string;
    created_at: string; can_market: boolean;
  }>();
  if (!c || c.org_id !== active.org_id) notFound();

  const [leadsRes, commsRes, consentsRes, noticeRes, authRes] = await Promise.all([
    supabase.from("leads").select("id, stage, created_at, updated_at").eq("contact_id", id).is("anonymized_at", null)
      .order("updated_at", { ascending: false }),
    supabase.from("communications").select("id, channel, kind, direction, summary, sent_at, created_at, blocked_reason, users:sent_by(full_name)")
      .eq("contact_id", id).order("created_at", { ascending: false }).limit(200),
    supabase.from("data_consents").select("purposes, channel, granted_at").eq("contact_id", id).is("revoked_at", null)
      .order("granted_at", { ascending: false }),
    supabase.from("current_legal_documents").select("id").eq("kind", "aviso_privacidad").maybeSingle(),
    supabase.from("contact_channel_authorizations").select("channel, authorized").eq("contact_id", id),
  ]);
  const leads = (leadsRes.data ?? []) as { id: string; stage: Stage; created_at: string; updated_at: string }[];
  const leadIds = leads.map((l) => l.id);
  const { data: acts } = leadIds.length
    ? await supabase.from("lead_activities").select("lead_id, kind, body, created_at").in("lead_id", leadIds)
        .order("created_at", { ascending: false }).limit(200)
    : { data: [] };
  const comms = (commsRes.data ?? []) as unknown as {
    id: string; channel: string; kind: string; direction: string; summary: string | null; sent_at: string | null; created_at: string;
    users: { full_name: string } | null;
  }[];
  const channelsOk = ((authRes.data ?? []) as { channel: string; authorized: boolean }[]).filter((a) => a.authorized).map((a) => channelLabels[a.channel] ?? a.channel);

  // Línea de tiempo única: comunicaciones + bitácora de todos sus leads.
  const events: Event[] = [
    ...comms.map((m) => ({
      at: m.sent_at ?? m.created_at,
      title: `${channelLabels[m.channel] ?? m.channel} · ${m.direction === "entrante" ? "entrante" : "saliente"} · ${kindLabels[m.kind] ?? m.kind}${m.users?.full_name ? ` · ${m.users.full_name}` : ""}`,
      body: m.summary,
    })),
    ...((acts ?? []) as { lead_id: string; kind: string; body: string | null; created_at: string }[]).map((a) => ({
      at: a.created_at,
      title: `Lead · ${activityLabels[a.kind] ?? a.kind}`,
      body: a.kind === "cambio_etapa" ? (a.body ?? "").split(" → ").map((s) => stageLabels[s as Stage] ?? s).join(" → ") : a.body,
      href: `/panel/leads/${a.lead_id}`,
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const readOnly = active.role === "solo_lectura";

  return (
    <div className="flex flex-col gap-4">
      <Link href="/panel/contactos" className="text-sm text-enlace underline">← Contactos</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[28px] leading-9 font-bold">{c.full_name || c.phone_e164}</h1>
          <p className="text-sm text-grafito">
            {c.phone_e164} · llegó por {sourceLabels[c.source as Source] ?? c.source} el {new Date(c.created_at).toLocaleDateString("es-CO")}
            {channelsOk.length > 0 && <> · acepta ofertas por {channelsOk.join(", ")}</>}
          </p>
        </div>
        {c.phone_e164 && (
          <a href={waLink("", c.phone_e164)} target="_blank" rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center rounded-md bg-whatsapp px-4 font-semibold text-white">Escribir por WhatsApp</a>
        )}
      </div>

      {!readOnly && <Card><EditContactForm id={c.id} fullName={c.full_name} email={c.email} /></Card>}

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Leads ({leads.length})</h2>
          {!readOnly && <NewLeadButton contactId={c.id} />}
        </div>
        {leads.length === 0 ? <p className="text-sm text-niebla">Sin leads.</p> : (
          <ul className="flex flex-col gap-2 text-sm">
            {leads.map((l) => (
              <li key={l.id}><Link className="text-enlace underline" href={`/panel/leads/${l.id}`}>
                {stageLabels[l.stage]} · abierto el {new Date(l.created_at).toLocaleDateString("es-CO")}</Link></li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="mb-3 text-lg font-semibold">Autorización de datos</h2>
        <ConsentPanel target="contact" contactId={c.id} phone={c.phone_e164} orgName={active.org_name}
          policyUrl={`${appUrl}/legal/aviso_privacidad`} hasNotice={!!noticeRes.data}
          active={(consentsRes.data ?? []) as { purposes: string[]; channel: string; granted_at: string }[]} readOnly={readOnly} />
      </Card>

      <Card>
        <h2 className="mb-3 text-lg font-semibold">Comunicaciones e historial</h2>
        {!readOnly && (
          <CommunicationForm contactId={c.id} canMarket={c.can_market}
            leads={leads.map((l) => ({ id: l.id, label: `${stageLabels[l.stage]} · ${new Date(l.created_at).toLocaleDateString("es-CO")}` }))} />
        )}
        <ol className="mt-4 flex flex-col gap-3">
          {events.map((e, i) => (
            <li key={i} className="border-l-2 border-borde pl-3 text-sm">
              <p className="text-xs text-niebla">
                {new Date(e.at).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })} · {e.href ? <Link className="underline" href={e.href}>{e.title}</Link> : e.title}
              </p>
              {e.body && <p className="whitespace-pre-wrap">{e.body}</p>}
            </li>
          ))}
        </ol>
      </Card>

      {!readOnly && (
        <details className="rounded-lg border border-err-borde bg-superficie p-5">
          <summary className="cursor-pointer font-semibold text-err-fg">El cliente pidió borrar sus datos</summary>
          <div className="mt-3"><SuppressForm contactId={c.id} /></div>
        </details>
      )}
    </div>
  );
}
