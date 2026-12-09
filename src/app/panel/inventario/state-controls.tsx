"use client";
import { useState, useTransition } from "react";
import { statusLabels, visibilityLabels } from "@/lib/vehicles";
import { setVehicleState } from "./actions";

const statusOptions = ["borrador", "disponible", "separado", "vendido", "retirado"] as const;

/** Dos selectores nativos: en el celular, tocar y elegir (2 toques, H-08). */
export function StateControls({ id, status, visibility, readOnly }: {
  id: string; status: string; visibility: string; readOnly?: boolean;
}) {
  const [s, setS] = useState(status);
  const [v, setV] = useState(visibility);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const cls = "min-h-11 rounded-md border border-borde-fuerte bg-superficie px-2 text-sm disabled:opacity-60";

  const change = (field: "status" | "visibility", value: string, prev: string, set: (x: string) => void) => {
    set(value); setError(null);
    start(async () => {
      const r = await setVehicleState(id, field, value);
      if (r.error) { set(prev); setError(r.error); }
    });
  };

  if (status === "bloqueado") {
    return <p className="text-sm font-medium text-err-fg">Bloqueado por revisión. Escribe a soporte.</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor={`st-${id}`}>Estado</label>
        <select id={`st-${id}`} className={cls} value={s} disabled={readOnly || pending}
          onChange={(e) => change("status", e.target.value, s, setS)}>
          {statusOptions.map((o) => <option key={o} value={o}>{statusLabels[o]}</option>)}
        </select>
        <label className="sr-only" htmlFor={`vis-${id}`}>Visibilidad</label>
        <select id={`vis-${id}`} className={cls} value={v} disabled={readOnly || pending}
          onChange={(e) => change("visibility", e.target.value, v, setV)}>
          {Object.entries(visibilityLabels).map(([o, l]) => <option key={o} value={o}>{l}</option>)}
        </select>
      </div>
      {error && <p role="alert" className="text-sm text-err-fg">{error}</p>}
    </div>
  );
}
