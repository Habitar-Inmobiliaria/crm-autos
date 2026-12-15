"use client";
import { useState, useSyncExternalStore } from "react";
import { shareLabels, shareLinks, type ShareTarget } from "@/lib/share";

const noop = () => () => {};
const ORDER: ShareTarget[] = ["whatsapp", "correo", "facebook", "x", "linkedin", "telegram"];

/** Botones para compartir la ficha: redes, correo, menú nativo del celular y copiar. */
export function ShareButtons({ url, title, compact = false }: { url: string; title: string; compact?: boolean }) {
  // En el servidor no hay navigator: el botón nativo aparece solo en el navegador que lo soporta.
  const canNative = useSyncExternalStore(noop, () => "share" in navigator, () => false);
  const [copied, setCopied] = useState(false);
  const links = shareLinks(url, title);
  const base = "inline-flex min-h-11 items-center justify-center rounded-md border border-borde px-3 text-sm font-semibold";

  return (
    <div className="flex flex-col gap-2">
      <ul className={`flex flex-wrap gap-2 ${compact ? "" : "justify-center"}`} aria-label="Compartir">
        {canNative && (
          <li>
            <button type="button" className={`${base} bg-asfalto text-white`}
              onClick={() => navigator.share({ title, url }).catch(() => {})}>
              Compartir…
            </button>
          </li>
        )}
        {ORDER.map((t) => (
          <li key={t}>
            <a href={links[t]} target={t === "correo" ? undefined : "_blank"} rel="noopener noreferrer"
              className={`${base} ${t === "whatsapp" ? "border-transparent bg-whatsapp text-white" : "bg-superficie"}`}>
              {shareLabels[t]}
            </a>
          </li>
        ))}
        <li>
          <button type="button" className={`${base} bg-superficie`}
            onClick={async () => { await navigator.clipboard.writeText(url); setCopied(true); }}>
            {copied ? "Copiado" : "Copiar enlace"}
          </button>
        </li>
      </ul>
      {canNative && (
        <p className="text-xs text-niebla">Para Instagram o TikTok usa &ldquo;Compartir…&rdquo; desde el celular.</p>
      )}
    </div>
  );
}
