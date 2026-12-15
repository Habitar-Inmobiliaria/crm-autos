"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { openStages, stageLabels, type Stage } from "@/lib/leads";
import { waLink } from "@/lib/whatsapp";
import { quickMove } from "./actions";
import { StageSelect } from "./stage-select";

export type CardData = {
  id: string; stage: Stage; name: string; subtitle: string; meta: string[]; late: boolean;
  matches: number; hasConsent: boolean; phone: string | null;
};

/**
 * Tablero por etapas. En computador se arrastran las tarjetas; en el celular
 * (sin arrastre táctil fiable) se usa el selector de cada tarjeta.
 * Las etapas que piden datos (Buscándole carro, Financiación, Perdido) abren la ficha.
 */
export function Kanban({ cards: initial, readOnly }: { cards: CardData[]; readOnly: boolean }) {
  const router = useRouter();
  const [cards, setCards] = useState(initial);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();

  const drop = (stage: Stage) => {
    const id = dragId;
    setDragId(null); setOver(null);
    const card = cards.find((c) => c.id === id);
    if (!card || card.stage === stage) return;
    const prev = card.stage;
    setCards((cs) => cs.map((c) => (c.id === id ? { ...c, stage } : c)));
    setError(null);
    start(async () => {
      const r = await quickMove(card.id, stage);
      if (r.needsDetail || r.error) setCards((cs) => cs.map((c) => (c.id === card.id ? { ...c, stage: prev } : c)));
      if (r.needsDetail) router.push(`/panel/leads/${card.id}?etapa=${stage}#etapa`);
      if (r.error) setError(r.error);
    });
  };

  return (
    <>
      {error && <p role="alert" className="rounded-md bg-err-bg px-3 py-2 text-sm text-err-fg">{error}</p>}
      <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-4" role="list" aria-label="Embudo de leads">
        {openStages.map((s) => {
          const col = cards.filter((c) => c.stage === s);
          return (
            <section key={s} role="listitem" aria-labelledby={`col-${s}`}
              onDragOver={(e) => { if (!readOnly && dragId) { e.preventDefault(); setOver(s); } }}
              onDragLeave={() => setOver((o) => (o === s ? null : o))}
              onDrop={(e) => { e.preventDefault(); drop(s); }}
              className={`flex min-h-40 w-[85%] shrink-0 snap-start flex-col gap-2 rounded-lg p-2 transition-colors sm:w-72 ${over === s ? "bg-info-bg ring-2 ring-enlace" : "bg-fondo"}`}>
              <h2 id={`col-${s}`} className="flex items-center justify-between px-1 text-sm font-semibold">
                {stageLabels[s]} <span className="text-niebla">{col.length}</span>
              </h2>
              <ul className="flex flex-col gap-2">
                {col.map((c) => (
                  <li key={c.id} draggable={!readOnly}
                    onDragStart={(e) => { setDragId(c.id); e.dataTransfer.effectAllowed = "move"; }}
                    onDragEnd={() => { setDragId(null); setOver(null); }}
                    className={`flex flex-col gap-2 rounded-lg border bg-superficie p-3 ${readOnly ? "" : "cursor-grab active:cursor-grabbing"} ${c.late ? "border-err-borde" : "border-borde"} ${dragId === c.id ? "opacity-50" : ""}`}>
                    <Link href={`/panel/leads/${c.id}`} className="font-semibold hover:underline">{c.name}</Link>
                    <p className="text-sm text-grafito">{c.subtitle}</p>
                    <p className="flex flex-wrap gap-x-2 text-xs text-niebla">
                      {c.meta.map((m, i) => <span key={i} className={c.late && m.startsWith("seguimiento") ? "font-semibold text-err-fg" : ""}>{i ? "· " : ""}{m}</span>)}
                    </p>
                    {c.matches > 0 && (
                      <Link href={`/panel/leads/${c.id}`} className="self-start rounded-full bg-ok-bg px-2 py-0.5 text-xs font-semibold text-ok-fg">
                        {c.matches} {c.matches === 1 ? "carro coincide" : "carros coinciden"}
                      </Link>
                    )}
                    {!c.hasConsent && <p className="text-xs font-medium text-dec-fg">Sin autorización de datos</p>}
                    <div className="flex items-start gap-2">
                      <div className="flex-1"><StageSelect id={c.id} stage={c.stage} readOnly={readOnly} /></div>
                      {c.phone && (
                        <a href={waLink("", c.phone)} target="_blank" rel="noopener noreferrer" aria-label={`Escribir a ${c.name} por WhatsApp`}
                          className="inline-flex min-h-11 items-center rounded-md bg-whatsapp px-3 text-sm font-semibold text-white">WA</a>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
