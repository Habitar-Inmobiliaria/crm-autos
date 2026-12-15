"use client";
import { useActionState, useState, useTransition } from "react";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import { sourceLabels } from "@/lib/leads";
import type { FormState } from "../leads/actions";
import { createContact, logCommunication, newLeadForContact, updateContact } from "./actions";

export function NewContactForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createContact, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {e.form && <Alert tone="error">{e.form}</Alert>}
      <Field label="Celular" error={e.phone}><input name="phone" type="tel" inputMode="tel" className={inputClass} aria-invalid={!!e.phone} /></Field>
      <Field label="Nombre (opcional)" error={e.fullName}><input name="fullName" className={inputClass} /></Field>
      <Field label="Correo (opcional)" error={e.email}><input name="email" type="email" className={inputClass} /></Field>
      <Field label="¿Cómo llegó?">
        <select name="source" defaultValue="whatsapp" className={inputClass}>
          {Object.entries(sourceLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </Field>
      <p className="text-xs text-niebla">
        Registra solo personas que te contactaron o que aceptaron que las contactes. No cargues listas compradas o heredadas:
        sin autorización de cada titular es una infracción a la Ley 1581.
      </p>
      <Button type="submit" disabled={pending}>{pending ? "Guardando…" : "Guardar contacto"}</Button>
    </form>
  );
}

export function EditContactForm({ id, fullName, email }: { id: string; fullName: string | null; email: string | null }) {
  const [state, action, pending] = useActionState<FormState, FormData>(updateContact.bind(null, id), {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" noValidate>
      <Field label="Nombre" error={e.fullName}><input name="fullName" defaultValue={fullName ?? ""} className={inputClass} /></Field>
      <Field label="Correo" error={e.email}><input name="email" type="email" defaultValue={email ?? ""} className={inputClass} /></Field>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</Button>
      {e.form && <div className="sm:col-span-3"><Alert tone="error">{e.form}</Alert></div>}
      {state.ok && <div className="sm:col-span-3"><Alert tone="ok">{state.ok}</Alert></div>}
    </form>
  );
}

export function CommunicationForm({ contactId, leads, canMarket }: {
  contactId: string; leads: { id: string; label: string }[]; canMarket: boolean;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(logCommunication.bind(null, contactId), {});
  const [direction, setDirection] = useState("saliente");
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      {e.form && <Alert tone="error">{e.form}</Alert>}
      {state.ok && <Alert tone="ok">{state.ok}</Alert>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Dirección">
          <select name="direction" value={direction} onChange={(ev) => setDirection(ev.target.value)} className={inputClass}>
            <option value="saliente">Le escribí / lo llamé</option>
            <option value="entrante">Me escribió / me llamó</option>
          </select>
        </Field>
        <Field label="Canal">
          <select name="channel" defaultValue="whatsapp" className={inputClass}>
            <option value="whatsapp">WhatsApp</option><option value="llamada">Llamada</option>
            <option value="presencial">En persona</option><option value="email">Correo</option><option value="sms">SMS</option>
          </select>
        </Field>
        {direction === "saliente" && (
          <Field label="Tipo" error={e.kind} hint={canMarket ? undefined : "Sin autorización para ofertas: solo respuestas a lo que pidió."}>
            <select name="kind" defaultValue="servicio" className={inputClass}>
              <option value="servicio">Respuesta o seguimiento</option>
              <option value="comercial">Oferta de vehículos</option>
              <option value="transaccional">Trámite o documento</option>
            </select>
          </Field>
        )}
      </div>
      {leads.length > 0 && (
        <Field label="Lead relacionado (opcional)">
          <select name="leadId" defaultValue="" className={inputClass}>
            <option value="">Ninguno</option>
            {leads.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </Field>
      )}
      <Field label="Resumen" error={e.summary}><textarea name="summary" rows={2} className={`${inputClass} py-2`} /></Field>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Guardando…" : "Registrar comunicación"}</Button>
    </form>
  );
}

export function NewLeadButton({ contactId }: { contactId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-1">
      <Button type="button" variant="secondary" disabled={pending}
        onClick={() => start(async () => { const r = await newLeadForContact(contactId); if (r?.error) setError(r.error); })}>
        {pending ? "Creando…" : "Abrir lead"}
      </Button>
      {error && <p role="alert" className="text-sm text-err-fg">{error}</p>}
    </div>
  );
}
