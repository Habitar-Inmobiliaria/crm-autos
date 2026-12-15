import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { filesBucket, sha256Hex } from "@/lib/storage";
import { IDENTITY_PURPOSES, PHOTO_ANGLES, storageKey, validateUpload, type IdentityPurpose } from "@/lib/files";

const ANGLES = new Set<string>(PHOTO_ANGLES.map((a) => a.code));
const IDENTITY_COLUMN: Record<IdentityPurpose, string> = {
  rut: "rut_file_id", camara_comercio: "chamber_cert_file_id", identidad: "id_doc_file_id",
};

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
  // Los soportes de trámite van ligados a un ticket: tienen su propia ruta.
  if (check.purpose === "documento_tramite") return NextResponse.json({ error: "Tipo de archivo no permitido" }, { status: 400 });

  if ((IDENTITY_PURPOSES as string[]).includes(check.purpose)) {
    return uploadIdentity(supabase, user.id, String(form.get("orgId") ?? ""), check.purpose as IdentityPurpose, check.mime, bytes);
  }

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

/**
 * Soportes de identidad comercial (H-02). La base exige que la identidad
 * exista, sea editable por owner/admin con MFA y que el archivo sea de la
 * misma organización y del tipo correcto; si no, se borra el objeto.
 */
async function uploadIdentity(
  supabase: Awaited<ReturnType<typeof createClient>>, userId: string, orgId: string,
  purpose: IdentityPurpose, mime: Parameters<typeof storageKey>[3], bytes: Uint8Array<ArrayBuffer>,
) {
  if (!/^[0-9a-f-]{36}$/i.test(orgId)) return NextResponse.json({ error: "Organización inválida" }, { status: 400 });
  const { data: identity } = await supabase.from("org_identity").select("org_id").eq("org_id", orgId).maybeSingle();
  if (!identity) return NextResponse.json({ error: "Primero guarda los datos de identificación" }, { status: 400 });

  const fileId = crypto.randomUUID();
  const key = storageKey(orgId, purpose, fileId, mime);
  const sha256 = await sha256Hex(bytes);
  const bucket = await filesBucket();
  await bucket.put(key, bytes, { httpMetadata: { contentType: mime }, customMetadata: { org: orgId, sha256 } });

  const { error: fileError } = await supabase.from("files").insert({
    id: fileId, org_id: orgId, storage_key: key, mime, bytes: bytes.length, sha256, uploaded_by: userId, purpose,
  });
  if (fileError) {
    await bucket.delete(key);
    return NextResponse.json({ error: "No tienes permiso para subir archivos aquí" }, { status: 403 });
  }
  const { data, error } = await supabase.from("org_identity")
    .update({ [IDENTITY_COLUMN[purpose]]: fileId }).eq("org_id", orgId).select("org_id");
  if (error || !data?.length) {
    return NextResponse.json({ error: error?.message ?? "Solo owner o admin puede cambiar la identidad, y no mientras está en revisión" }, { status: 403 });
  }
  return NextResponse.json({ id: fileId });
}
