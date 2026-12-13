import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { filesBucket } from "@/lib/storage";

/** Foto de un carro de la red: solo para aliados de la misma red (la base decide). */
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
  const { data } = await (await createClient()).rpc("network_photo_file", { p_file: id });
  const file = (data as { storage_key: string; mime: string }[] | null)?.[0];
  if (!file) return new NextResponse(null, { status: 404 });
  const object = await (await filesBucket()).get(file.storage_key);
  if (!object) return new NextResponse(null, { status: 404 });
  return new NextResponse(object.body, {
    headers: {
      "Content-Type": file.mime, "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
