"use client";
import { useState, useTransition } from "react";
import { Button, Field, inputClass } from "@/components/ui";
import { allyInviteMessage } from "@/lib/allies";
import { waLink } from "@/lib/whatsapp";
import { createAllyInvitation, requestNetworkJoin } from "./actions";

export function InvitePanel({ appUrl, orgName, brandName }: { appUrl: string; orgName: string; brandName: string }) {
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const message = url ? allyInviteMessage(orgName, brandName, url) : "";

  return (
    <div className="flex flex-col gap-3">
      <Field label="¿A quién invitas? (opcional, solo para ti)" hint="Ej.: Juan, Autos del Café. No guardamos su teléfono ni su correo.">
        <input className={inputClass} maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
      </Field>
      <div>
        <Button type="button" disabled={pending} onClick={() => {
          setError(null); setCopied(false);
          start(async () => {
            const r = await createAllyInvitation(label.trim());
            if (r.error || !r.token) { setError(r.error ?? "No se pudo crear la invitación"); return; }
            setUrl(`${appUrl}/unete/${r.token}`); setLabel("");
          });
        }}>{pending ? "Creando…" : "Crear enlace de invitación"}</Button>
      </div>
      {error && <p role="alert" className="text-sm text-err-fg">{error}</p>}
      {url && (
        <div className="flex flex-col gap-2 rounded-md border border-borde p-3">
          <p className="break-all text-sm font-medium">{url}</p>
          <p className="text-xs text-niebla">Sirve para un solo negocio y vence en 14 días.</p>
          <div className="flex flex-wrap gap-2">
            <a className="inline-flex min-h-11 items-center justify-center rounded-md bg-whatsapp px-4 text-[15px] font-semibold text-white"
              href={waLink(message)} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>
            <a className="inline-flex min-h-11 items-center justify-center rounded-md border border-borde px-4 text-[15px] font-semibold"
              href={`mailto:?subject=${encodeURIComponent(`Te invito a ${brandName}`)}&body=${encodeURIComponent(message)}`}>Enviar por correo</a>
            <Button type="button" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(message); setCopied(true); }}>
              {copied ? "Copiado" : "Copiar mensaje"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function JoinButton({ invitedBy }: { invitedBy: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      {invitedBy && <p className="text-sm">Te invitó <strong>{invitedBy}</strong>.</p>}
      <div>
        <Button type="button" disabled={pending} onClick={() => start(async () => {
          setError(null);
          const r = await requestNetworkJoin();
          if (r.error) setError(r.error);
        })}>{pending ? "Enviando…" : "Pedir ingreso a la red"}</Button>
      </div>
      {error && <p role="alert" className="text-sm text-err-fg">{error}</p>}
    </div>
  );
}
