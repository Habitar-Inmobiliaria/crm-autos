"use client";
import { useActionState, useState } from "react";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import { ticketKindLabels, type TicketKind } from "@/lib/tickets";
import { createTicket, type FormState } from "../actions";

type Option = { id: string; label: string };

const suggestedTitle: Record<TicketKind, string> = {
  traspaso: "Traspaso", documentacion: "Documentación de ingreso", peritaje: "Peritaje",
  tramite_transito: "Trámite de tránsito", otro: "",
};

export function NewTicketForm({ vehicles, leads, assignees, me, defaultVehicle, defaultKind }: {
  vehicles: Option[]; leads: (Option & { vehicleId: string | null })[]; assignees: { id: string; name: string }[]; me: string;
  defaultVehicle?: string; defaultKind?: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(createTicket, {});
  const [vehicleId, setVehicleId] = useState(vehicles.some((v) => v.id === defaultVehicle) ? defaultVehicle! : vehicles[0].id);
  const [kind, setKind] = useState<TicketKind>(defaultKind && defaultKind in ticketKindLabels ? (defaultKind as TicketKind) : "traspaso");
  const plate = vehicles.find((v) => v.id === vehicleId)?.label.split(" · ")[0] ?? "";
  const [title, setTitle] = useState("");
  const vehicleLeads = leads.filter((l) => !l.vehicleId || l.vehicleId === vehicleId);
  const e = state.errors ?? {};

  return (
    <form action={action} className="flex flex-col gap-4">
      {e.form && <Alert tone="error">{e.form}</Alert>}
      <Field label="Vehículo" error={e.vehicleId}>
        <select name="vehicleId" className={inputClass} value={vehicleId} onChange={(ev) => setVehicleId(ev.target.value)}>
          {vehicles.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
        </select>
      </Field>
      <Field label="Tipo" hint="Traspaso, documentación y peritaje traen una lista de requisitos lista para usar." error={e.kind}>
        <select name="kind" className={inputClass} value={kind} onChange={(ev) => setKind(ev.target.value as TicketKind)}>
          {(Object.keys(ticketKindLabels) as TicketKind[]).map((k) => <option key={k} value={k}>{ticketKindLabels[k]}</option>)}
        </select>
      </Field>
      <Field label="Título" error={e.title}>
        <input name="title" className={inputClass} required minLength={3} maxLength={140}
          value={title} placeholder={suggestedTitle[kind] ? `${suggestedTitle[kind]} ${plate}` : "Qué hay que hacer"}
          onChange={(ev) => setTitle(ev.target.value)}
          onFocus={() => { if (!title && suggestedTitle[kind]) setTitle(`${suggestedTitle[kind]} ${plate}`); }} />
      </Field>
      <Field label="Lead o comprador (opcional)" error={e.leadId}>
        <select name="leadId" className={inputClass} defaultValue="">
          <option value="">Sin lead</option>
          {vehicleLeads.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Responsable" error={e.assignedTo}>
          <select name="assignedTo" className={inputClass} defaultValue={assignees.some((a) => a.id === me) ? me : ""}>
            <option value="">Sin asignar</option>
            {assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
        <Field label="Fecha límite (opcional)" error={e.dueOn}>
          <input type="date" name="dueOn" className={inputClass} />
        </Field>
      </div>
      <Button type="submit" disabled={pending} className="self-start">{pending ? "Creando…" : "Crear ticket"}</Button>
    </form>
  );
}
