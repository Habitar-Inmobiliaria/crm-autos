import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// POST para que un enlace o imagen de terceros no pueda cerrar la sesión.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  return NextResponse.redirect(new URL("/ingresar", request.nextUrl.origin), { status: 303 });
}
