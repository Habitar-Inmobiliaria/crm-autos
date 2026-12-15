"use client";
import { useActionState, useState, useTransition } from "react";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import {
  createAppointment, saveContactEmail, sendLeadEmail, sendWhatsapp, setAppointmentStatus, type FormState,
} from "./comms-actions";

function Result({ s }: { s: FormState }) {
  return (
    <>
      {s.errors?.form && <Alert tone="error">{s.errors.form}</Alert>}
      {s.ok && <Alert tone="ok">{s.ok}</Alert>}
      {s.warn && <Alert tone="aviso">{s.warn}</Alert>}
    </>
  );
}

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

export function AppointmentForm({ leadId, googleEmail, canMoveStage }: { leadId: string; googleEmail: string | null; canMoveStage: boolean }) {
  const [s, action, pending] = useActionState<FormState, FormData>(createAppointment.bind(null, leadId), {});
  const e = s.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <Result s={s} />
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Fecha" error={e.date}><input type="date" name="date" min={today()} required className={inputClass} /></Field>
        <Field label="Hora"><input type="time" name="time" defaultValue="10:00" step={900} required className={inputClass} /></Field>
        <Field label="Duración" error={e.duration}>
          <select name="duration" defaultValue="60" className={inputClass}>
            <option value="30">30 min</option><option value="60">1 hora</option><option value="90">1 h 30</option><option value="120">2 horas</option>
          </select>
        </Field>
        <Field label="Lugar"><input name="place" placeholder="Patio, dirección…" className={inputClass} /></Field>
      </div>
      <Field label="Notas (opcional)"><input name="notes" className={inputClass} /></Field>
      <div className="flex flex-col gap-1 text-sm">
        {googleEmail ? (
          <label className="flex items-center gap-2"><input type="checkbox" name="google" defaultChecked className="size-4" /> Poner en mi Google Calendar ({googleEmail})</label>
        ) : (
          <p className="text-niebla">Conecta Google Calendar en <a href="/panel/integraciones" className="text-enlace underline">Integraciones</a> para que la cita quede en tu calendario.</p>
        )}
        {canMoveStage && <label className="flex items-center gap-2"><input type="checkbox" name="moveStage" defaultChecked className="size-4" /> Pasar el lead a la etapa Cita</label>}
      </div>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Agendando…" : "Agendar cita"}</Button>
    </form>
  );
}

export function AppointmentActions({ leadId, apptId }: { leadId: string; apptId: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const act = (status: string) => start(async () => { const r = await setAppointmentStatus(leadId, apptId, status); setErr(r.error ?? null); });
  return (
    <span className="flex flex-wrap gap-2">
      <button disabled={pending} onClick={() => act("realizada")} className="min-h-11 text-enlace underline">Se hizo</button>
      <button disabled={pending} onClick={() => act("no_asistio")} className="min-h-11 text-enlace underline">No vino</button>
      <button disabled={pending} onClick={() => act("cancelada")} className="min-h-11 text-err-fg underline">Cancelar</button>
      {err && <span role="alert" className="text-err-fg">{err}</span>}
    </span>
  );
}

type Template = { name: string; language: string; category: string; body: string; param_count: number };

export function WhatsappComposer({ leadId, windowOpenUntil, templates }: { leadId: string; windowOpenUntil: string | null; templates: Template[] }) {
  const [s, action, pending] = useActionState<FormState, FormData>(sendWhatsapp.bind(null, leadId), {});
  const open = !!windowOpenUntil && new Date(windowOpenUntil) > new Date();
  const [tpl, setTpl] = useState(open ? "" : templates[0] ? `${templates[0].name}:${templates[0].language}` : "");
  const t = templates.find((x) => `${x.name}:${x.language}` === tpl);
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <Result s={s} />
      <p className="text-sm text-grafito">
        {open
          ? `Conversación abierta hasta ${new Date(windowOpenUntil!).toLocaleString("es-CO", { timeStyle: "short", dateStyle: "short" })}: puedes escribir libre.`
          : "Pasaron más de 24 horas desde el último mensaje del cliente: Meta solo permite plantillas aprobadas (tienen costo)."}
      </p>
      <Field label="Tipo de mensaje">
        <select name="template" value={tpl} onChange={(e) => setTpl(e.target.value)} className={inputClass}>
          {open && <option value="">Mensaje libre</option>}
          {templates.map((x) => (
            <option key={`${x.name}:${x.language}`} value={`${x.name}:${x.language}`}>
              Plantilla {x.name} ({x.category === "marketing" ? "comercial" : "utilidad"})
            </option>
          ))}
        </select>
      </Field>
      {t ? (
        <>
          <p className="rounded-md bg-fondo p-3 text-sm whitespace-pre-wrap">{t.body}</p>
          {t.category === "marketing" && <Alert tone="aviso">Mensaje comercial: solo con autorización, en horario hábil y una vez por semana (Ley 2300).</Alert>}
          {Array.from({ length: t.param_count }, (_, i) => (
            <Field key={i} label={`Variable {{${i + 1}}}`}><input name="param" required className={inputClass} /></Field>
          ))}
        </>
      ) : open ? (
        <>
          <Field label="Mensaje" error={s.errors?.body}><textarea name="body" rows={3} className={`${inputClass} py-2`} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="commercial" className="size-4" /> Es una oferta o promoción (no algo que el cliente preguntó)</label>
        </>
      ) : (
        <Alert tone="info">No hay plantillas aprobadas. Créalas en WhatsApp Manager y sincronízalas en Integraciones.</Alert>
      )}
      <Button type="submit" variant="whatsapp" disabled={pending || (!open && !t)}>{pending ? "Enviando…" : "Enviar por WhatsApp"}</Button>
    </form>
  );
}

export function EmailComposer({ leadId }: { leadId: string }) {
  const [s, action, pending] = useActionState<FormState, FormData>(sendLeadEmail.bind(null, leadId), {});
  const e = s.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      <Result s={s} />
      <Field label="Asunto" error={e.subject}><input name="subject" className={inputClass} /></Field>
      <Field label="Mensaje" error={e.body}><textarea name="body" rows={4} className={`${inputClass} py-2`} /></Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="service" className="size-4" />
        Responde algo que el cliente pidió (si no, cuenta como comercial y aplica la Ley 2300)
      </label>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Enviando…" : "Enviar correo"}</Button>
    </form>
  );
}

export function ContactEmailForm({ leadId, contactId }: { leadId: string; contactId: string }) {
  const [s, action, pending] = useActionState<FormState, FormData>(saveContactEmail.bind(null, leadId, contactId), {});
  return (
    <form action={action} className="flex flex-wrap items-end gap-2" noValidate>
      <Result s={s} />
      <Field label="Correo del cliente" error={s.errors?.email}><input type="email" name="email" className={inputClass} /></Field>
      <Button type="submit" variant="secondary" disabled={pending}>Guardar</Button>
    </form>
  );
}
