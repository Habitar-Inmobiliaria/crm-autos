"use client";
import { useActionState, useMemo, useState, useTransition } from "react";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import {
  financingStatusLabels, lostReasons, privacyNotice, purposeLabels, stageLabels, stages,
  type Purpose, type Stage, type Wants,
} from "@/lib/leads";
import { cities } from "@/lib/cities";
import { vehicleClasses } from "@/lib/vehicles";
import { waLink } from "@/lib/whatsapp";
import { addNote, moveLead, recordConsent, revokeConsent, suppressContact, type FormState } from "../actions";

const toDateInput = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Bogota" }) : "");

export function StageForm({ id, stage, initial, wants, nextActionAt, financing, soldPrice, canFinance, readOnly }: {
  id: string; soldPrice: number | null; stage: Stage; initial: Stage; wants: Wants | null; nextActionAt: string | null;
  financing: { entity: string | null; status: string | null; amount: number | null };
  canFinance: boolean; readOnly: boolean;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(moveLead.bind(null, id), {});
  const [target, setTarget] = useState<Stage>(initial);
  const e = state.errors ?? {};
  const w = wants ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {e.form && <Alert tone="error">{e.form}</Alert>}
      {state.ok && <Alert tone="ok">{state.ok}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Etapa">
          <select name="stage" value={target} disabled={readOnly} className={inputClass}
            onChange={(ev) => setTarget(ev.target.value as Stage)}>
            {stages.map((s) => <option key={s} value={s}>{stageLabels[s]}{s === stage ? " (actual)" : ""}</option>)}
          </select>
        </Field>
        <Field label="Próximo seguimiento" error={e.nextActionAt} hint={target === "buscando" ? "Obligatorio en esta etapa." : undefined}>
          <input type="date" name="nextActionAt" defaultValue={toDateInput(nextActionAt)} disabled={readOnly} className={inputClass} />
        </Field>
      </div>

      {target === "buscando" && (
        <fieldset className="grid gap-4 rounded-md border border-borde p-3 sm:grid-cols-3">
          <legend className="px-1 text-sm font-semibold">Qué busca (sin datos personales: esto puede ir a la red)</legend>
          {e.wants && <p role="alert" className="text-sm text-err-fg sm:col-span-3">{e.wants}</p>}
          <Field label="Tipo">
            <select name="w_tipo" defaultValue={w.tipo ?? ""} className={inputClass}>
              <option value="">Cualquiera</option>
              {Object.entries(vehicleClasses).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="Marca" hint="Como aparece en el catálogo, ej. Mazda"><input name="w_marca" defaultValue={w.marca ?? ""} className={inputClass} /></Field>
          <Field label="Año desde"><input name="w_anio_min" type="number" inputMode="numeric" defaultValue={w.anio_min ?? ""} className={inputClass} /></Field>
          <Field label="Precio máximo"><input name="w_precio_max" type="number" inputMode="numeric" defaultValue={w.precio_max ?? ""} className={inputClass} /></Field>
          <Field label="Ciudad">
            <select name="w_ciudad" defaultValue={w.ciudad ?? ""} className={inputClass}>
              <option value="">Cualquiera</option>
              {Object.entries(cities).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="Detalles (solo para ti)" hint="No sale a la red."><input name="w_notas" defaultValue={w.notas ?? ""} placeholder="Automática, 4x4…" className={inputClass} /></Field>
        </fieldset>
      )}

      {target === "financiacion" && (
        canFinance ? (
          <fieldset className="grid gap-4 rounded-md border border-borde p-3 sm:grid-cols-3">
            <legend className="px-1 text-sm font-semibold">Solicitud de crédito</legend>
            <Field label="Entidad" error={e.financingEntity}>
              <input name="financingEntity" defaultValue={financing.entity ?? ""} className={inputClass} />
            </Field>
            <Field label="Estado" error={e.financingStatus}>
              <select name="financingStatus" defaultValue={financing.status ?? "por_radicar"} className={inputClass}>
                {Object.entries(financingStatusLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Field>
            <Field label="Monto solicitado">
              <input name="financingAmount" inputMode="numeric" defaultValue={financing.amount ?? ""} className={inputClass} />
            </Field>
            <p className="text-xs text-niebla sm:col-span-3">
              No registres puntajes, reportes de centrales de riesgo ni ingresos: esos datos se rigen por la Ley 1266 y no deben quedar aquí.
            </p>
          </fieldset>
        ) : (
          <Alert tone="aviso">
            Para pasar a Financiación el cliente debe autorizar que sus datos vayan a entidades de financiación.
            Envíale el aviso con esa finalidad y registra su respuesta abajo.
          </Alert>
        )
      )}

      {target === "vendido" && (
        <Field label="Precio final de venta" error={e.soldPrice} hint="Para tus métricas. Si el carro es tuyo, márcalo también como vendido en el inventario.">
          <input name="soldPrice" inputMode="numeric" defaultValue={soldPrice ?? ""} className={inputClass} />
        </Field>
      )}

      {target === "perdido" && (
        <Field label="Motivo" error={e.lostReason}>
          <select name="lostReason" defaultValue="" className={inputClass}>
            <option value="" disabled>Elige…</option>
            {lostReasons.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </Field>
      )}

      {!readOnly && (
        <Button type="submit" disabled={pending || (target === "financiacion" && !canFinance)}>
          {pending ? "Guardando…" : target === stage ? "Guardar" : `Mover a ${stageLabels[target]}`}
        </Button>
      )}
    </form>
  );
}

const channels = { whatsapp: "WhatsApp", llamada: "Llamada", presencial: "En persona", email: "Correo" };

export function ConsentPanel({ target = "lead", leadId, contactId, phone, orgName, policyUrl, hasNotice, active, readOnly }: {
  target?: "lead" | "contact"; leadId?: string; contactId: string; phone: string | null; orgName: string; policyUrl: string; hasNotice: boolean;
  active: { purposes: string[]; channel: string; granted_at: string }[]; readOnly: boolean;
}) {
  const [purposes, setPurposes] = useState<Purpose[]>(["gestion_venta", "contacto_comercial"]);
  const [state, action, pending] = useActionState<FormState, FormData>(
    recordConsent.bind(null, target, target === "lead" ? leadId! : contactId), {});
  const [revokeErr, setRevokeErr] = useState<string | null>(null);
  const [revoking, startRevoke] = useTransition();
  const notice = useMemo(() => privacyNotice({ orgName, policyUrl, purposes }), [orgName, policyUrl, purposes]);
  const e = state.errors ?? {};
  const toggle = (p: Purpose) =>
    setPurposes((cur) => (p === "gestion_venta" ? cur : cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));

  return (
    <div className="flex flex-col gap-4">
      {active.length > 0 ? (
        <ul className="flex flex-col gap-2 text-sm">
          {active.map((c, i) => (
            <li key={i} className="rounded-md bg-ok-bg px-3 py-2 text-ok-fg">
              Autorizó por {channels[c.channel as keyof typeof channels] ?? c.channel} el{" "}
              {new Date(c.granted_at).toLocaleDateString("es-CO")}: {c.purposes.map((p) => purposeLabels[p as Purpose] ?? p).join("; ")}.
            </li>
          ))}
        </ul>
      ) : (
        <Alert tone="aviso">Sin autorización: puedes responder lo que pregunta, pero no guardarlo para ofertas ni compartir sus datos.</Alert>
      )}

      {!hasNotice ? (
        <Alert tone="error">
          Aún no hay un aviso de privacidad vigente cargado en la plataforma, así que no se puede registrar la autorización.
          Escribe a soporte.
        </Alert>
      ) : !readOnly && (
        <form action={action} className="flex flex-col gap-4" noValidate>
          {e.form && <Alert tone="error">{e.form}</Alert>}
          {state.ok && <Alert tone="ok">{state.ok}</Alert>}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold">1. Elige para qué le pides autorización</legend>
            {(Object.keys(purposeLabels) as Purpose[]).map((p) => (
              <label key={p} className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" name="purposes" value={p} checked={purposes.includes(p)} disabled={p === "gestion_venta"}
                  onChange={() => toggle(p)} className="size-5" />
                {purposeLabels[p]}{p === "gestion_venta" && " (obligatoria)"}
              </label>
            ))}
            {/* El checkbox deshabilitado no se envía: */}
            <input type="hidden" name="purposes" value="gestion_venta" />
            {e.purposes && <p role="alert" className="text-sm text-err-fg">{e.purposes}</p>}
          </fieldset>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold">2. Envíale el aviso</p>
            {phone && (
              <a href={waLink(notice, phone)} target="_blank" rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center justify-center rounded-md bg-whatsapp px-4 font-semibold text-white">
                Enviar aviso por WhatsApp
              </a>
            )}
            <details className="text-sm text-grafito"><summary className="cursor-pointer">Ver el texto</summary>
              <p className="mt-2 whitespace-pre-wrap">{notice}</p></details>
          </div>
          <p className="text-sm font-semibold">3. Registra su respuesta</p>
          <Field label="Canal">
            <select name="channel" defaultValue="whatsapp" className={inputClass}>
              {Object.entries(channels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <Field label="Evidencia" error={e.evidence} hint="Pega lo que respondió y la hora, ej.: “Sí, acepto” · 15/12 10:02. Guarda también la captura en tu celular.">
            <textarea name="evidence" rows={2} className={`${inputClass} py-2`} />
          </Field>
          <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Guardando…" : "Registrar autorización"}</Button>
        </form>
      )}

      {active.length > 0 && !readOnly && (
        <div className="flex flex-col gap-1">
          <button type="button" disabled={revoking} className="self-start text-sm text-enlace underline"
            onClick={() => startRevoke(async () => { const r = await revokeConsent(contactId, "whatsapp"); setRevokeErr(r.error ?? null); })}>
            El cliente revocó su autorización
          </button>
          {revokeErr && <p role="alert" className="text-sm text-err-fg">{revokeErr}</p>}
        </div>
      )}
    </div>
  );
}

export function NoteForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addNote.bind(null, id), {});
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      {e.form && <Alert tone="error">{e.form}</Alert>}
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <Field label="Tipo">
          <select name="kind" defaultValue="nota" className={inputClass}>
            <option value="nota">Nota</option><option value="llamada">Llamada</option>
            <option value="cita">Cita</option><option value="tarea">Tarea</option>
          </select>
        </Field>
        <Field label="Qué pasó" error={e.body}>
          <textarea name="body" rows={2} className={`${inputClass} py-2`} />
        </Field>
      </div>
      <Field label="Próximo seguimiento (opcional)">
        <input type="date" name="nextActionAt" className={inputClass} />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Guardando…" : "Agregar a la bitácora"}</Button>
    </form>
  );
}

export function SuppressForm({ contactId }: { contactId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(suppressContact.bind(null, contactId), {});
  // Borra los datos en todos los leads y comunicaciones del contacto.
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-3" noValidate>
      {e.form && <Alert tone="error">{e.form}</Alert>}
      <p className="text-sm text-grafito">
        Borra nombre, teléfono y notas de este cliente en todos sus leads. No se puede deshacer. Queda constancia de la solicitud.
        Tienes 15 días hábiles para atender un reclamo (Ley 1581, art. 15).
      </p>
      <Field label="Canal por el que lo pidió">
        <select name="channel" defaultValue="whatsapp" className={inputClass}>
          {Object.entries(channels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </Field>
      <Field label="Detalle (opcional, sin datos personales)"><input name="notes" className={inputClass} /></Field>
      <Field label="Escribe SUPRIMIR para confirmar" error={e.confirm}>
        <input name="confirm" autoComplete="off" className={inputClass} />
      </Field>
      <button type="submit" disabled={pending}
        className="min-h-11 rounded-md bg-err-fg px-4 font-semibold text-white disabled:opacity-60">
        {pending ? "Suprimiendo…" : "Suprimir datos del cliente"}
      </button>
    </form>
  );
}
