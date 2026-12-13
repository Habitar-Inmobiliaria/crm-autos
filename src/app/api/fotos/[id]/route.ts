import { NextResponse, type NextRequest } from "next/server";
import { createPublicClient } from "@/lib/supabase/public";
import { filesBucket } from "@/lib/storage";

/**
 * Foto de un vehículo publicado. La base solo devuelve la llave si el
 * vehículo sigue público, así que retirar la publicación apaga la foto
 * (salvo la copia en caché de hasta 10 minutos).
 */
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });

  const { data } = await createPublicClient().rpc("public_photo_file", { p_file: id });
  const file = (data as { storage_key: string; mime: string }[] | null)?.[0];
  if (!file) return new NextResponse(null, { status: 404 });

  const object = await (await filesBucket()).get(file.storage_key);
  if (!object) return new NextResponse(null, { status: 404 });

  return new NextResponse(object.body, {
    headers: {
      "Content-Type": file.mime,
      "Cache-Control": "public, max-age=600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
