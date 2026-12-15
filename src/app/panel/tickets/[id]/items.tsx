"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, inputClass } from "@/components/ui";
import type { ItemStatus } from "@/lib/tickets";
import { addItem, setItem } from "../actions";

type Item = { id: string; label: string; hint: string | null; required: boolean; needs_file: boolean;
  status: ItemStatus; file_id: string | null; note: string | null };

export function ItemRow({ ticketId, item, purpose, readOnly, statusLabels }: {
  ticketId: string; item: Item; purpose: "documento_tramite" | "peritaje"; readOnly: boolean;
  statusLabels: Record<ItemStatus, string>;
}) {
  const router = useRouter();
  const [status, setStatus] = useState(item.status);
  const [note, setNote] = useState(item.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, start] = useTransition();

  const save = (next: ItemStatus, nextNote = note) => {
    const prev = status;
    setStatus(next); setError(null);
    start(async () => {
      const r = await setItem(ticketId, item.id, next, nextNote);
      if (r.error) { setStatus(prev); setError(r.error); }
    });
  };

  async function upload(file: File) {
    setBusy(true); setError(null);
    const fd = new FormData();
    fd.set("itemId", item.id);
    fd.set("purpose", purpose);
    fd.set("file", file);
    const res = await fetch("/api/tickets/soporte", { method: "POST", body: fd });
    setBusy(false);
    if (!res.ok) return setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "No se pudo subir el soporte");
    router.refresh();
  }

  const options: ItemStatus[] = item.required ? ["pendiente", "hecho"] : ["pendiente", "hecho", "no_aplica"];
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="font-medium">
            {item.label}
            {item.required && <span className="ml-1 text-xs font-semibold text-err-fg">Obligatorio</span>}
          </p>
          {item.hint && <p className="text-sm text-niebla">{item.hint}</p>}
        </div>
        <label className="sr-only" htmlFor={`it-${item.id}`}>Estado de {item.label}</label>
        <select id={`it-${item.id}`} value={status} disabled={readOnly || pending}
          onChange={(e) => save(e.target.value as ItemStatus)}
          className="min-h-11 shrink-0 rounded-md border border-borde-fuerte bg-superficie px-2 text-sm disabled:opacity-60">
          {options.map((o) => <option key={o} value={o}>{statusLabels[o]}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {item.file_id ? (
          <a className="text-enlace underline" href={`/api/archivos/${item.file_id}`} target="_blank" rel="noopener">Ver soporte</a>
        ) : item.needs_file ? (
          <span className="text-dec-fg">Sin soporte</span>
        ) : null}
        {!readOnly && item.needs_file && (
          <label className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-borde-fuerte px-3 font-semibold">
            {busy ? "Subiendo…" : item.file_id ? "Reemplazar soporte" : "Adjuntar PDF o foto"}
            <input type="file" accept={purpose === "peritaje" ? "application/pdf" : "application/pdf,image/*"} className="sr-only" disabled={busy}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
          </label>
        )}
      </div>
      {readOnly ? (
        item.note && <p className="text-sm text-grafito">Nota: {item.note}</p>
      ) : (
        <>
          <label className="sr-only" htmlFor={`nt-${item.id}`}>Nota de {item.label}</label>
          <input id={`nt-${item.id}`} className={`${inputClass} text-sm`} maxLength={1000} value={note}
            placeholder="Nota (radicado, fecha, organismo…)" onChange={(e) => setNote(e.target.value)}
            onBlur={() => { if (note !== (item.note ?? "")) save(status, note); }} />
        </>
      )}
      {error && <p role="alert" className="text-sm text-err-fg">{error}</p>}
    </li>
  );
}

export function AddItem({ ticketId }: { ticketId: string }) {
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => {
      e.preventDefault(); setError(null);
      start(async () => { const r = await addItem(ticketId, label); if (r.error) setError(r.error); else setLabel(""); });
    }}>
      <label className="sr-only" htmlFor={`add-${ticketId}`}>Nuevo paso</label>
      <input id={`add-${ticketId}`} className={inputClass} maxLength={200} value={label} placeholder="Agregar un paso propio"
        onChange={(e) => setLabel(e.target.value)} />
      <Button type="submit" variant="secondary" disabled={pending || label.trim().length < 2}>Agregar paso</Button>
      {error && <p role="alert" className="text-sm text-err-fg">{error}</p>}
    </form>
  );
}
