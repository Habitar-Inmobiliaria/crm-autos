"use client";
import { useActionState } from "react";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import { thirdPartyLabels, ticketStatusLabels, type TicketKind, type TicketStatus } from "@/lib/tickets";
import { updateTicket, type FormState } from "../actions";

export function TicketControls({ ticketId, readOnly, missing, kind, assignees, defaults }: {
  ticketId: string; readOnly: boolean; missing: number; kind: TicketKind;
  assignees: { id: string; name: string }[];
  defaults: { status: TicketStatus; assignedTo: string; dueOn: string; thirdPartyKind: string; thirdPartyName: string; closeNote: string };
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(updateTicket.bind(null, ticketId), {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4">
      {e.form && <Alert tone="error">{e.form}</Alert>}
      {state.ok && <Alert tone="ok">Cambios guardados.</Alert>}
      <fieldset disabled={readOnly || pending} className="grid gap-4 sm:grid-cols-2">
        <Field label="Estado" hint={missing > 0 ? `Para resolverlo faltan ${missing} requisito(s) o soporte(s).` : undefined} error={e.status}>
          <select name="status" className={inputClass} defaultValue={defaults.status}>
            {(Object.keys(ticketStatusLabels) as TicketStatus[]).map((s) => <option key={s} value={s}>{ticketStatusLabels[s]}</option>)}
          </select>
        </Field>
        <Field label="Responsable" error={e.assignedTo}>
          <select name="assignedTo" className={inputClass} defaultValue={defaults.assignedTo}>
            <option value="">Sin asignar</option>
            {assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
        <Field label="Fecha límite" error={e.dueOn}>
          <input type="date" name="dueOn" className={inputClass} defaultValue={defaults.dueOn} />
        </Field>
        <Field label="Tercero que hace el trámite" hint={kind === "peritaje" ? "Obligatorio para cerrar un peritaje: elige «Perito o CDA»." : undefined} error={e.thirdPartyKind}>
          <select name="thirdPartyKind" className={inputClass} defaultValue={defaults.thirdPartyKind}>
            <option value="">Ninguno</option>
            {Object.entries(thirdPartyLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="Nombre del tercero" hint="Nombre o razón social y NIT. No escribas cédulas de personas." error={e.thirdPartyName}>
          <input name="thirdPartyName" className={inputClass} maxLength={140} defaultValue={defaults.thirdPartyName} />
        </Field>
        <Field label="Nota de cierre" error={e.closeNote}>
          <input name="closeNote" className={inputClass} maxLength={2000} defaultValue={defaults.closeNote} />
        </Field>
      </fieldset>
      {!readOnly && <Button type="submit" disabled={pending} className="self-start">{pending ? "Guardando…" : "Guardar cambios"}</Button>}
    </form>
  );
}
