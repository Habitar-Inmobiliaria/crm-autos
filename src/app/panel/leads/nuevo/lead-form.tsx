"use client";
import { useActionState } from "react";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import { sourceLabels } from "@/lib/leads";
import { createLead, type FormState } from "../actions";

export function LeadForm({ vehicles }: { vehicles: { id: string; label: string }[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createLead, {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {e.form && <Alert tone="error">{e.form}</Alert>}
      <Field label="Celular" error={e.phone} hint="El número desde el que te escribió.">
        <input name="phone" type="tel" inputMode="tel" autoComplete="off" required className={inputClass}
          aria-invalid={!!e.phone} placeholder="300 123 4567" />
      </Field>
      <Field label="Nombre (opcional)" error={e.fullName}>
        <input name="fullName" className={inputClass} autoComplete="off" />
      </Field>
      <Field label="¿Cómo llegó?" error={e.source}>
        <select name="source" defaultValue="whatsapp" className={inputClass}>
          {Object.entries(sourceLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </Field>
      <Field label="Primer mensaje (opcional)" error={e.firstMessage}
        hint="Pégalo tal cual: si trae el enlace de una ficha, el carro queda asociado solo.">
        <textarea name="firstMessage" rows={3} className={`${inputClass} py-2`} />
      </Field>
      {vehicles.length > 0 && (
        <Field label="Carro de tu inventario (opcional)" error={e.vehicleId}>
          <select name="vehicleId" defaultValue="" className={inputClass}>
            <option value="">Ninguno o lo detecto del mensaje</option>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
        </Field>
      )}
      <Field label="Nota (opcional)" error={e.note}>
        <textarea name="note" rows={2} className={`${inputClass} py-2`} />
      </Field>
      <p className="text-xs text-niebla">
        Puedes registrarlo y responderle de una vez. Para guardarlo y enviarle ofertas después, envíale el aviso de privacidad
        desde la ficha del lead y registra su respuesta (Ley 1581 de 2012).
      </p>
      <Button type="submit" disabled={pending}>{pending ? "Guardando…" : "Registrar lead"}</Button>
    </form>
  );
}
