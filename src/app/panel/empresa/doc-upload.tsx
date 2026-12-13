"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** Sube un soporte de identidad (RUT, cámara de comercio, documento). Privado: solo tu equipo y staff. */
export function DocUpload({ orgId, purpose, label, fileId, disabled }: {
  orgId: string; purpose: "rut" | "camara_comercio" | "identidad"; label: string; fileId: string | null; disabled: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true); setError(null);
    const fd = new FormData();
    fd.set("orgId", orgId); fd.set("purpose", purpose); fd.set("file", file);
    const res = await fetch("/api/archivos", { method: "POST", body: fd });
    setBusy(false);
    if (!res.ok) return setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "No se pudo subir el documento");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-1 border-b border-borde py-3 last:border-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold">{label}</p>
          {fileId
            ? <a className="text-sm text-enlace underline" href={`/api/archivos/${fileId}`} target="_blank" rel="noopener">Ver documento cargado</a>
            : <p className="text-sm text-dec-fg">Sin cargar</p>}
        </div>
        {!disabled && (
          <label className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-borde-fuerte px-4 text-sm font-semibold">
            {busy ? "Subiendo…" : fileId ? "Reemplazar" : "Subir PDF o foto"}
            <input type="file" accept="application/pdf,image/*" className="sr-only" disabled={busy}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
          </label>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-err-fg">{error}</p>}
    </div>
  );
}
