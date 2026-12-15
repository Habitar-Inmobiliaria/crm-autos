"use client";
import { useActionState, useEffect, useRef } from "react";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import { addComment, type FormState } from "../actions";

export function CommentForm({ ticketId }: { ticketId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addComment.bind(null, ticketId), {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-2">
      {state.errors?.form && <Alert tone="error">{state.errors.form}</Alert>}
      <Field label="Nuevo comentario" hint="Queda en la bitácora con tu nombre y la hora. Evita escribir números de cédula o datos de salud." error={state.errors?.body}>
        <textarea name="body" rows={3} maxLength={2000} className={`${inputClass} py-2`} required />
      </Field>
      <Button type="submit" variant="secondary" disabled={pending} className="self-start">{pending ? "Guardando…" : "Agregar comentario"}</Button>
    </form>
  );
}
