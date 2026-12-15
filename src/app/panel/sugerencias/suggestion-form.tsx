"use client";
import { useActionState, useEffect, useRef } from "react";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import { suggestionCategories } from "@/lib/suggestions";
import { createSuggestion, type SuggestionState } from "./actions";

export function SuggestionForm({ brandName }: { brandName: string }) {
  const [state, action, pending] = useActionState<SuggestionState, FormData>(createSuggestion, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok) form.current?.reset(); }, [state]);
  const e = state.errors ?? {};

  return (
    <form ref={form} action={action} className="flex flex-col gap-4">
      <Field label="Tema" error={e.category}>
        <select name="category" className={inputClass} defaultValue="">
          <option value="" disabled>Elige uno</option>
          {Object.entries(suggestionCategories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
      <Field label="¿Qué te gustaría que hiciera la plataforma?" error={e.title}>
        <input name="title" maxLength={120} className={inputClass} placeholder="Ej.: avisarme cuando un aliado suba una camioneta" />
      </Field>
      <Field label="Cuéntanos para qué te sirve" error={e.body}
        hint="No incluyas datos de clientes (nombres, cédulas, teléfonos).">
        <textarea name="body" rows={4} maxLength={2000} className={`${inputClass} py-2`} />
      </Field>
      <p className="text-xs text-niebla">
        Al enviar tu idea aceptas que {brandName} la use libremente para mejorar el producto, sin pago, regalías ni
        derechos sobre lo que se construya. No hay compromiso de desarrollarla.
      </p>
      {e.form && <Alert tone="error">{e.form}</Alert>}
      {state.ok && <Alert tone="ok">¡Gracias! Recibimos tu sugerencia.</Alert>}
      <div><Button disabled={pending}>{pending ? "Enviando…" : "Enviar sugerencia"}</Button></div>
    </form>
  );
}
