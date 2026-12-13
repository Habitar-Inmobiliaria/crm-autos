"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { waLink } from "@/lib/whatsapp";
import { createShareLink } from "../actions";

/** Compartir la ficha por WhatsApp, con la marca de la organización o en blanco (H-10). */
export function SharePanel({ vehicleId, title, appUrl }: { vehicleId: string; title: string; appUrl: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();

  const make = (mode: "con_marca" | "en_blanco") => {
    setError(null); setCopied(false);
    start(async () => {
      const r = await createShareLink(vehicleId, mode);
      if (r.error || !r.code) { setUrl(null); setError(r.error ?? "No se pudo crear el enlace"); return; }
      setUrl(`${appUrl}/v/${r.code}`);
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" disabled={pending} onClick={() => make("con_marca")}>Con mi marca</Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => make("en_blanco")}>En blanco</Button>
      </div>
      <p className="text-xs text-niebla">
        &ldquo;En blanco&rdquo; quita tu nombre comercial de la parte de arriba. Los datos del vendedor siempre se muestran, porque la ley lo exige.
      </p>
      {error && <p role="alert" className="text-sm text-err-fg">{error}</p>}
      {url && (
        <div className="flex flex-col gap-2 rounded-md border border-borde p-3">
          <p className="break-all text-sm font-medium">{url}</p>
          <div className="flex flex-wrap gap-2">
            <a className="inline-flex min-h-11 items-center justify-center rounded-md bg-whatsapp px-4 text-[15px] font-semibold text-white"
              href={waLink(`${title}\n${url}`)} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>
            <Button type="button" variant="secondary" onClick={async () => {
              await navigator.clipboard.writeText(url); setCopied(true);
            }}>{copied ? "Copiado" : "Copiar enlace"}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
