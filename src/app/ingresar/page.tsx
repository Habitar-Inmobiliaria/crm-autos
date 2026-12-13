import type { Metadata } from "next";
import { AuthShell } from "@/components/ui";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Ingresar" };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  // Solo rutas internas: evita redirecciones abiertas a sitios ajenos.
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/panel";
  return (
    <AuthShell title="Ingresa a tu panel" subtitle="Te enviamos un código a tu correo. Si es tu primera vez, se crea tu cuenta.">
      <LoginForm next={safeNext} />
    </AuthShell>
  );
}
