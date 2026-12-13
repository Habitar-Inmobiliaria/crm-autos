"use client";
import { useActionState } from "react";
import { Alert, Button } from "@/components/ui";
import { acceptLegal } from "./actions";

type Item = { id: string; title: string; version: string; body: string; isDraft: boolean };

export function AcceptForm({ items }: { items: Item[] }) {
  const [state, action, pending] = useActionState(acceptLegal, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      {items.some((i) => i.isDraft) && (
        <Alert tone="aviso">Entorno de pruebas: estos textos son borradores sin revisión de abogado.</Alert>
      )}
      {items.map((item) => (
        <div key={item.id} className="rounded-lg border border-borde bg-superficie">
          <details>
            <summary className="cursor-pointer p-4 font-semibold">
              {item.title} <span className="text-xs font-normal text-niebla">· versión {item.version}</span>
            </summary>
            <div className="max-h-72 overflow-y-auto border-t border-borde p-4 text-sm whitespace-pre-wrap text-grafito">
              {item.body}
            </div>
          </details>
          <label className="flex min-h-11 items-start gap-3 border-t border-borde p-4 text-sm">
            {/* Casilla sin marcar por defecto (Ley 1581: la autorización debe ser expresa). */}
            <input type="checkbox" name="doc" value={item.id} required className="mt-0.5 h-5 w-5 accent-asfalto" />
            <span>He leído y acepto {item.title.toLowerCase()}.</span>
          </label>
        </div>
      ))}
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <Button disabled={pending}>{pending ? "Guardando…" : "Aceptar y entrar"}</Button>
    </form>
  );
}
