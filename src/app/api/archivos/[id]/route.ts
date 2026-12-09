import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { filesBucket } from "@/lib/storage";

/**
 * Sirve un archivo privado. En lugar de una URL firmada que cualquiera podría
 * reenviar, cada petición se valida con la sesión: si el RLS no deja ver la
 * fila en app.files, el archivo no existe para ese usuario.
 */
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });

  const supabase = await createClient();
  const { data: file } = await supabase.from("files").select("storage_key, mime").eq("id", id).maybeSingle();
  if (!file) return new NextResponse(null, { status: 404 });

  const object = await (await filesBucket()).get(file.storage_key);
  if (!object) return new NextResponse(null, { status: 404 });

  return new NextResponse(object.body, {
    headers: {
      "Content-Type": file.mime,
      "Cache-Control": "private, max-age=300",
      "Content-Disposition": file.mime === "application/pdf" ? "inline; filename=documento.pdf" : "inline",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
