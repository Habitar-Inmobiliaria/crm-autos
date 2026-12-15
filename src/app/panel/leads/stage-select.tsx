"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { stageLabels, stages, type Stage } from "@/lib/leads";
import { quickMove } from "./actions";

/** Selector nativo en la tarjeta. Las etapas que piden datos abren la ficha del lead. */
export function StageSelect({ id, stage, readOnly }: { id: string; stage: Stage; readOnly?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState<Stage>(stage);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-1">
      <label className="sr-only" htmlFor={`stage-${id}`}>Etapa</label>
      <select id={`stage-${id}`} value={value} disabled={readOnly || pending}
        className="min-h-11 rounded-md border border-borde-fuerte bg-superficie px-2 text-sm disabled:opacity-60"
        onChange={(e) => {
          const next = e.target.value as Stage;
          const prev = value;
          setValue(next); setError(null);
          start(async () => {
            const r = await quickMove(id, next);
            if (r.needsDetail) { setValue(prev); router.push(`/panel/leads/${id}?etapa=${next}#etapa`); return; }
            if (r.error) { setValue(prev); setError(r.error); }
          });
        }}>
        {stages.map((s) => <option key={s} value={s}>{stageLabels[s]}</option>)}
      </select>
      {error && <p role="alert" className="text-xs text-err-fg">{error}</p>}
    </div>
  );
}
