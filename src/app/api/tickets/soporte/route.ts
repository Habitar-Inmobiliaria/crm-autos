import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { filesBucket, sha256Hex } from "@/lib/storage";
import { storageKey, TICKET_PURPOSES, validateUpload } from "@/lib/files";
import { ticketDbError } from "@/lib/tickets";

/**
 * Sube el soporte de un ítem de ticket (cédulas, contrato, paz y salvo,
 * informe de peritaje). La base decide: si el usuario no ve el ítem, no
 * existe; si no puede escribir o el ticket está cerrado, el enlace falla.
 * Los archivos 'documento_tramite' solo los leen roles que escriben.
 */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sesión requerida" }, { status: 401 });

  const form = await request.formData();
  const itemId = String(form.get("itemId") ?? "");
  const purpose = String(form.get("purpose") ?? "");
  const file = form.get("file");
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) return NextResponse.json({ error: "Ítem inválido" }, { status: 400 });
  if (!(TICKET_PURPOSES as readonly string[]).includes(purpose)) return NextResponse.json({ error: "Tipo de archivo no permitido" }, { status: 400 });
  if (!(file instanceof Blob)) return NextResponse.json({ error: "Falta el archivo" }, { status: 400 });

  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = validateUpload(purpose, bytes);
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

  const { data: item } = await supabase.from("ticket_items")
    .select("id, ticket_id, tickets(org_id, status)").eq("id", itemId).maybeSingle();
  const ticket = item?.tickets as unknown as { org_id: string; status: string } | null;
  if (!item || !ticket) return NextResponse.json({ error: "Ítem no encontrado" }, { status: 404 });
  if (["resuelto", "cancelado"].includes(ticket.status)) {
    return NextResponse.json({ error: "El ticket está cerrado: reábrelo para adjuntar soportes" }, { status: 409 });
  }

  const fileId = crypto.randomUUID();
  const key = storageKey(ticket.org_id, check.purpose, fileId, check.mime);
  const sha256 = await sha256Hex(bytes);
  const bucket = await filesBucket();
  await bucket.put(key, bytes, { httpMetadata: { contentType: check.mime }, customMetadata: { org: ticket.org_id, sha256 } });

  const { error: fileError } = await supabase.from("files").insert({
    id: fileId, org_id: ticket.org_id, storage_key: key, mime: check.mime, bytes: bytes.length,
    sha256, uploaded_by: user.id, purpose: check.purpose,
  });
  if (fileError) {
    await bucket.delete(key);
    return NextResponse.json({ error: "No tienes permiso para subir archivos aquí" }, { status: 403 });
  }

  const { data: linked, error } = await supabase.from("ticket_items")
    .update({ file_id: fileId }).eq("id", itemId).select("id");
  if (error || !linked?.length) {
    return NextResponse.json({ error: error ? ticketDbError(error) : "No tienes permiso para cambiar este ticket" }, { status: 403 });
  }
  return NextResponse.json({ id: fileId });
}
