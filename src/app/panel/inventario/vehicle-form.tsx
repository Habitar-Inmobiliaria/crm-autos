"use client";
import { useActionState, useMemo, useState } from "react";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import { vehicleClasses } from "@/lib/vehicles";
import type { Catalog } from "@/lib/catalog";
import type { VehicleFormState } from "./actions";

type Defaults = Partial<Record<string, string | number | boolean | null>> & { makeId?: number; lineId?: number };

export function VehicleForm({
  catalog, action, defaults = {}, submitLabel,
}: {
  catalog: Catalog;
  action: (s: VehicleFormState, f: FormData) => Promise<VehicleFormState>;
  defaults?: Defaults;
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [makeId, setMakeId] = useState<number | "">(defaults.makeId ?? "");
  const [lineId, setLineId] = useState<number | "">(defaults.lineId ?? "");
  const [versionId, setVersionId] = useState<number | "">((defaults.versionId as number) ?? "");
  const lines = useMemo(() => catalog.lines.filter((l) => l.make_id === makeId), [catalog, makeId]);
  // Si la línea ya tiene versiones reales, la genérica solo aparece para vehículos que ya la usan.
  const versions = useMemo(() => {
    const all = catalog.versions.filter((v) => v.line_id === lineId);
    const real = all.filter((v) => !v.is_generic);
    return real.length ? all.filter((v) => !v.is_generic || v.id === defaults.versionId) : all;
  }, [catalog, lineId, defaults.versionId]);
  const e = state.errors ?? {};
  const d = (k: string) => (defaults[k] ?? "") as string;

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      <fieldset className="grid gap-4 sm:grid-cols-3">
        <legend className="mb-2 text-sm font-semibold text-grafito">Catálogo</legend>
        <Field label="Marca">
          <select className={inputClass} value={makeId} required
            onChange={(ev) => { setMakeId(Number(ev.target.value) || ""); setLineId(""); setVersionId(""); }}>
            <option value="">Elige…</option>
            {catalog.makes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
        <Field label="Línea">
          <select className={inputClass} value={lineId} required disabled={!makeId}
            onChange={(ev) => {
              const id = Number(ev.target.value) || "";
              setLineId(id);
              const vs = catalog.versions.filter((v) => v.line_id === id);
              setVersionId(vs.length === 1 && vs[0].is_generic ? vs[0].id : "");
            }}>
            <option value="">Elige…</option>
            {lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </Field>
        <Field label="Versión" error={e.versionId}>
          <select name="versionId" className={inputClass} value={versionId} required disabled={!lineId}
            onChange={(ev) => setVersionId(Number(ev.target.value) || "")}>
            <option value="">Elige…</option>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}{v.year_from ? ` (${v.year_from}–${v.year_to ?? "hoy"})` : ""}
              </option>
            ))}
          </select>
        </Field>
      </fieldset>
      <p className="-mt-3 text-xs text-niebla">
        ¿No encuentras la marca o la línea? Escríbenos a soporte y la agregamos al catálogo.
      </p>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Placa" hint="Privada: nunca se muestra completa en la red ni en la web." error={e.plate}>
          <input name="plate" className={`${inputClass} uppercase`} defaultValue={d("plate")} required autoCapitalize="characters"
            placeholder="ABC123" maxLength={7} aria-invalid={!!e.plate} />
        </Field>
        <Field label="Año modelo" error={e.modelYear}>
          <input name="modelYear" className={inputClass} inputMode="numeric" defaultValue={d("modelYear")} required maxLength={4} />
        </Field>
        <Field label="Clase" error={e.vehicleClass}>
          <select name="vehicleClass" className={inputClass} defaultValue={d("vehicleClass") || "automovil"}>
            {Object.entries(vehicleClasses).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Kilometraje" error={e.mileageKm}>
          <input name="mileageKm" className={inputClass} inputMode="numeric" defaultValue={d("mileageKm")} required />
        </Field>
        <Field label="Color">
          <input name="color" className={inputClass} defaultValue={d("color")} maxLength={40} />
        </Field>
        <Field label="Servicio">
          <select name="serviceType" className={inputClass} defaultValue={d("serviceType") || "particular"}>
            <option value="particular">Particular</option>
            <option value="publico">Público</option>
            <option value="oficial">Oficial</option>
          </select>
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Precio (COP)" error={e.priceCop}>
          <input name="priceCop" className={inputClass} inputMode="numeric" defaultValue={d("priceCop")} required placeholder="48.500.000" />
        </Field>
        <Field label="Comisión para aliados (%)" hint="Opcional. Lo que pagas a quien traiga el comprador." error={e.allyCommissionPct}>
          <input name="allyCommissionPct" className={inputClass} inputMode="decimal" defaultValue={d("allyCommissionPct")} placeholder="2" />
        </Field>
        <Field label="Zona o barrio" hint="Nunca la dirección exacta.">
          <input name="locationZone" className={inputClass} defaultValue={d("locationZone")} maxLength={60} placeholder="Norte, Armenia" />
        </Field>
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {[["negotiable", "Precio negociable"], ["acceptsTradein", "Recibe vehículo en parte de pago"], ["financeable", "Se puede financiar"]].map(([n, l]) => (
          <label key={n} className="flex min-h-11 items-center gap-2">
            <input type="checkbox" name={n} defaultChecked={Boolean(defaults[n] ?? n === "negotiable")} className="h-5 w-5 accent-asfalto" /> {l}
          </label>
        ))}
      </div>

      <Field label="Descripción" hint="Estado, mantenimientos, dueños anteriores. Solo lo que puedas sostener: lo que declares aquí es información al consumidor.">
        <textarea name="description" rows={4} className={`${inputClass} py-2`} defaultValue={d("description")} maxLength={2000} />
      </Field>

      {e.form && <Alert tone="error">{e.form}</Alert>}
      <Button disabled={pending} className="self-start">{pending ? "Guardando…" : submitLabel}</Button>
    </form>
  );
}
