"use client";
import { useActionState, useState } from "react";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import { waLink } from "@/lib/whatsapp";
import { createInvitation, type InviteState } from "./actions";

export function InviteForm({ canInviteAdmin }: { canInviteAdmin: boolean }) {
  const [state, action, pending] = useActionState<InviteState, FormData>(createInvitation, {});
  const [copied, setCopied] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="grid gap-4 sm:grid-cols-[1fr_200px_auto] sm:items-end">
        <Field label="Correo de la persona">
          <input name="email" type="email" required className={inputClass} autoComplete="off" />
        </Field>
        <Field label="Rol">
          <select name="role" className={inputClass} defaultValue="asesor">
            <option value="asesor">Asesor</option>
            <option value="solo_lectura">Solo lectura</option>
            {canInviteAdmin && <option value="admin">Administrador</option>}
          </select>
        </Field>
        <Button disabled={pending}>{pending ? "Creando…" : "Crear invitación"}</Button>
      </form>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.link && (
        <div className="flex flex-col gap-3 rounded-md bg-ok-bg p-4 text-ok-fg">
          <p className="text-sm">
            {state.emailed ? `Le enviamos el enlace a ${state.email}. ` : ""}
            Este enlace sirve una sola vez y vence en 72 horas. Solo funciona si entra con {state.email}.
          </p>
          <code className="break-all rounded-sm bg-superficie p-2 text-xs text-grafito">{state.link}</code>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary"
              onClick={async () => { await navigator.clipboard.writeText(state.link!); setCopied(true); }}>
              {copied ? "Copiado" : "Copiar enlace"}
            </Button>
            <a className="inline-flex min-h-11 items-center rounded-md bg-whatsapp px-4 text-[15px] font-semibold text-white"
              href={waLink(`Te invité a nuestro equipo. Entra con tu correo ${state.email}: ${state.link}`)} target="_blank" rel="noopener">
              Enviar por WhatsApp
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
