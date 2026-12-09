import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { filesBucket, sha256Hex } from "@/lib/storage";
import { PHOTO_ANGLES, storageKey, validateUpload } from "@/lib/files";

const ANGLES = new Set<string>(PHOTO_ANGLES.map((a) => a.code));

/**
 * Sube una foto o el mandato de un vehículo.
 * Permisos: los decide la base. Si el usuario no puede ver el vehículo, no hay
 * vehículo; si no puede escribir (solo lectura, otra organización), el insert
 * en app.files falla por RLS y el objeto subido a R2 se borra.
 */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sesión requerida" }, { status: 401 });

  const form = await request.formData();
  const vehicleId = String(form.get("vehicleId") ?? "");
  const purpose = String(form.get("purpose") ?? "");
  const angle = form.get("angle") ? String(form.get("angle")) : null;
  const file = form.get("file");
  if (!(file instanceof Blob)) return NextResponse.json({ error: "Falta el archivo" }, { status: 400 });
  if (angle && !ANGLES.has(angle)) return NextResponse.json({ error: "Ángulo inválido" }, { status: 400 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = validateUpload(purpose, bytes);
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

  const { data: vehicle } = await supabase.from("vehicles").select("id, org_id").eq("id", vehicleId).maybeSingle();
  if (!vehicle) return NextResponse.json({ error: "Vehículo no encontrado" }, { status: 404 });

  const fileId = crypto.randomUUID();
  const key = storageKey(vehicle.org_id, check.purpose, fileId, check.mime);
  const sha256 = await sha256Hex(bytes);
  const bucket = await filesBucket();
  await bucket.put(key, bytes, { httpMetadata: { contentType: check.mime }, customMetadata: { org: vehicle.org_id, sha256 } });

  const { error: fileError } = await supabase.from("files").insert({
    id: fileId, org_id: vehicle.org_id, storage_key: key, mime: check.mime, bytes: bytes.length,
    sha256, uploaded_by: user.id, purpose: check.purpose,
  });
  if (fileError) {
    await bucket.delete(key);
    return NextResponse.json({ error: "No tienes permiso para subir archivos aquí" }, { status: 403 });
  }

  const link =
    check.purpose === "mandato"
      ? await supabase.from("vehicles").update({ sale_mandate_file_id: fileId }).eq("id", vehicle.id)
      : await supabase.from("vehicle_media").insert({
          vehicle_id: vehicle.id, file_id: fileId, kind: check.purpose, angle,
          sort_order: angle ? PHOTO_ANGLES.findIndex((a) => a.code === angle) : 100,
        });
  if (link.error) return NextResponse.json({ error: link.error.message }, { status: 400 });

  return NextResponse.json({ id: fileId });
}
