"use client";
import { useState } from "react";
import { Button } from "@/components/ui";

/**
 * Consulta manual en fuentes oficiales (provisional, mientras se contrata el
 * acceso oficial con la Concesión RUNT).
 *
 * Reglas:
 * - La plataforma NUNCA consulta ni lee estas páginas por el usuario (sin
 *   scraping). Solo abre el sitio oficial en una pestaña nueva y deja la placa
 *   lista para copiar. El usuario escribe los datos y resuelve el captcha.
 * - La consulta del RUNT pide el documento del propietario: solo se hace con su
 *   autorización (mandato de venta, Ley 1581 de 2012).
 * - Lo que el usuario anote a partir de aquí es "declarado" o "documento",
 *   nunca "verificado".
 */
export const OFFICIAL_SOURCES = {
  runt: "https://www.runt.gov.co/",
  simit: "https://www.fcm.org.co/simit/#/home-public",
} as const;

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button type="button" variant="secondary" onClick={async () => {
      try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000); }
      catch { setCopied(false); }
    }}>{copied ? "Copiada" : label}</Button>
  );
}

const linkClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-asfalto px-4 text-[15px] font-semibold text-white hover:bg-grafito";

export function RuntCheck({ plate }: { plate: string }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md border border-borde px-3 py-2 font-mono text-lg font-semibold tracking-widest">{plate}</span>
        <CopyButton value={plate} label="Copiar placa" />
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="font-semibold">SOAT, tecnomecánica y gravámenes (RUNT)</h3>
        <ol className="list-decimal pl-5 text-sm text-niebla">
          <li>Abre el RUNT y entra a la consulta ciudadana de vehículos.</li>
          <li>Procedencia: nacional. Consultar por: placa. Pega la placa.</li>
          <li>Escribe el tipo y número de documento del propietario, tal como aparecen en el mandato.</li>
          <li>Guarda una captura de pantalla con la fecha de la consulta.</li>
        </ol>
        <div>
          <a className={linkClass} href={OFFICIAL_SOURCES.runt} target="_blank" rel="noopener noreferrer">Abrir RUNT</a>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="font-semibold">Multas y comparendos (SIMIT)</h3>
        <p className="text-sm text-niebla">En &ldquo;Estado de cuenta&rdquo; pega la placa. Las multas son del propietario y bloquean el traspaso.</p>
        <div>
          <a className={linkClass} href={OFFICIAL_SOURCES.simit} target="_blank" rel="noopener noreferrer">Abrir SIMIT</a>
        </div>
      </div>

      <p className="rounded-md bg-dec-bg px-3 py-2.5 text-xs text-dec-fg">
        Consulta con el documento del propietario solo si el propietario lo autorizó en el mandato. Lo que encuentres es un dato
        consultado por ti en la fecha de la consulta, no una verificación de la plataforma. No publiques el nombre ni el
        documento del propietario, ni el valor de sus multas. Antes de cerrar el negocio, vuelve a consultar y pide el
        certificado de tradición al organismo de tránsito.
      </p>
    </div>
  );
}
