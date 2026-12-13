"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { PHOTO_ANGLES, MIN_PHOTOS } from "@/lib/files";
import { compressImage } from "@/lib/compress-image";
import { deletePhoto } from "../actions";

type Photo = { id: string; file_id: string; angle: string | null };

export function PhotoUploader({ vehicleId, photos, readOnly }: { vehicleId: string; photos: Photo[]; readOnly: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const byAngle = new Map(photos.filter((p) => p.angle).map((p) => [p.angle!, p]));
  const extras = photos.filter((p) => !p.angle || !PHOTO_ANGLES.some((a) => a.code === p.angle));

  async function upload(file: File, angle: string | null) {
    setBusy(angle ?? "extra"); setError(null);
    try {
      const blob = await compressImage(file);
      const fd = new FormData();
      fd.set("vehicleId", vehicleId);
      fd.set("purpose", "foto");
      if (angle) fd.set("angle", angle);
      fd.set("file", blob, "foto");
      const res = await fetch("/api/archivos", { method: "POST", body: fd });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "No se pudo subir la foto");
      start(() => router.refresh());
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo subir la foto");
    } finally {
      setBusy(null);
    }
  }

  function remove(p: Photo) {
    setError(null);
    start(async () => {
      const r = await deletePhoto(vehicleId, p.id);
      if (r.error) setError(r.error); else router.refresh();
    });
  }

  const slot = (key: string, label: string, tip: string | null, photo: Photo | undefined, angle: string | null) => (
    <li key={key} className="flex flex-col gap-1.5">
      <div className="relative aspect-[4/3] overflow-hidden rounded-md border border-borde bg-neutro-bg">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/archivos/${photo.file_id}`} alt={label} className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center p-2 text-center text-xs text-niebla">
            {busy === (angle ?? "extra") ? "Subiendo…" : tip}
          </span>
        )}
        {!readOnly && !photo && (
          <label className="absolute inset-0 cursor-pointer">
            <span className="sr-only">Subir foto: {label}</span>
            <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={!!busy}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f, angle); }} />
          </label>
        )}
      </div>
      <div className="flex items-center justify-between gap-1 text-xs">
        <span className="font-medium">{label}</span>
        {!readOnly && photo && (
          <button type="button" className="min-h-8 px-1 text-err-fg underline" onClick={() => remove(photo)}>Quitar foto {label.toLowerCase()}</button>
        )}
      </div>
    </li>
  );

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-grafito">
        {photos.length} de {MIN_PHOTOS} fotos mínimas. Toma cada ángulo con buena luz; la foto se comprime y se le quita la ubicación antes de subir.
      </p>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {PHOTO_ANGLES.map((a) => slot(a.code, a.label, a.tip, byAngle.get(a.code), a.code))}
        {extras.map((p, i) => slot(p.id, `Adicional ${i + 1}`, null, p, null))}
        {!readOnly && slot("nueva-extra", "Foto adicional", "Toca para agregar", undefined, null)}
      </ul>
      {error && <p role="alert" className="text-sm text-err-fg">{error}</p>}
    </div>
  );
}
