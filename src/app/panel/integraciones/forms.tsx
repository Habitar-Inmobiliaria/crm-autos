"use client";
import { useActionState } from "react";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import { connectWhatsapp, disconnectGoogle, disconnectWhatsapp, syncTemplates, type FormState } from "./actions";

function Result({ s }: { s: FormState }) {
  return <>{s.errors?.form && <Alert tone="error">{s.errors.form}</Alert>}{s.ok && <Alert tone="ok">{s.ok}</Alert>}</>;
}

export function DisconnectGoogle() {
  const [s, action, pending] = useActionState<FormState>(disconnectGoogle, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <Result s={s} />
      <Button type="submit" variant="secondary" disabled={pending}>{pending ? "Desconectando…" : "Desconectar Google"}</Button>
    </form>
  );
}

export function WhatsappForm({ connected }: { connected: boolean }) {
  const [s, action, pending] = useActionState<FormState, FormData>(connectWhatsapp, {});
  const e = s.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Result s={s} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone number ID" error={e.phoneNumberId} hint="WhatsApp Manager → Configuración de la API">
          <input name="phoneNumberId" inputMode="numeric" className={inputClass} />
        </Field>
        <Field label="WhatsApp Business Account ID" error={e.wabaId}>
          <input name="wabaId" inputMode="numeric" className={inputClass} />
        </Field>
        <Field label="Número que ven los clientes" error={e.displayPhone}>
          <input name="displayPhone" placeholder="+57 300 000 0000" className={inputClass} />
        </Field>
        <Field label="Token permanente" error={e.token} hint="Del usuario del sistema, con whatsapp_business_messaging y management. Se guarda cifrado.">
          <input name="token" type="password" autoComplete="off" className={inputClass} />
        </Field>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="autoReply" defaultChecked className="mt-1 size-4" />
        <span>Al primer mensaje de alguien sin autorización, responder con el aviso de privacidad y botones para autorizar (recomendado: deja la evidencia de la autorización).</span>
      </label>
      <Button type="submit" disabled={pending}>{pending ? "Probando con Meta…" : connected ? "Reemplazar conexión" : "Conectar WhatsApp"}</Button>
    </form>
  );
}

export function WhatsappTools() {
  const [s1, sync, p1] = useActionState<FormState>(syncTemplates, {});
  const [s2, off, p2] = useActionState<FormState>(disconnectWhatsapp, {});
  return (
    <div className="flex flex-col gap-2">
      <Result s={s1} /><Result s={s2} />
      <div className="flex flex-wrap gap-2">
        <form action={sync}><Button type="submit" variant="secondary" disabled={p1}>{p1 ? "Sincronizando…" : "Sincronizar plantillas"}</Button></form>
        <form action={off}><Button type="submit" variant="ghost" disabled={p2}>Desconectar WhatsApp</Button></form>
      </div>
    </div>
  );
}
