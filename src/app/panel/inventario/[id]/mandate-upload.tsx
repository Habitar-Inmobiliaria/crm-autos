"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function MandateUpload({ vehicleId, fileId, readOnly }: { vehicleId: string; fileId: string | null; readOnly: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true); setError(null);
    const fd = new FormData();
    fd.set("vehicleId", vehicleId);
    fd.set("purpose", "mandato");
    fd.set("file", file);
    const res = await fetch("/api/archivos", { method: "POST", body: fd });
    setBusy(false);
    if (!res.ok) return setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "No se pudo subir el documento");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-grafito">
        Tarjeta de propiedad a tu nombre, o contrato de consignación o mandato firmado por el dueño. Es privado: solo tu equipo y el staff de revisión lo ven.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {fileId ? (
          <a className="text-enlace underline" href={`/api/archivos/${fileId}`} target="_blank" rel="noopener">Ver documento cargado</a>
        ) : (
          <span className="text-sm text-dec-fg">Sin documento</span>
        )}
        {!readOnly && (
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
