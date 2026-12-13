import type { Metadata } from "next";
import { AuthShell } from "@/components/ui";
import { requireUser } from "@/lib/gate";
import { MfaForm } from "./mfa-form";

export const metadata: Metadata = { title: "Verificación en dos pasos" };

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  // Solo destinos conocidos: nunca redirigir a una URL que venga de afuera.
  const next = (await searchParams).next === "/staff" ? "/staff" : "/panel";
  const { supabase } = await requireUser("/seguridad/mfa");
  const { data } = await supabase.auth.mfa.listFactors();
  const verified = (data?.totp ?? []).find((f) => f.status === "verified");
  return (
    <AuthShell
      title={verified ? "Confirma que eres tú" : "Protege tu cuenta"}
      subtitle={
        verified
          ? "Escribe el código de 6 dígitos de tu app de autenticación."
          : "Como dueño o administrador manejas datos de clientes y del negocio. Activa la verificación en dos pasos con una app como Google Authenticator o Microsoft Authenticator."
      }
    >
      <MfaForm factorId={verified?.id ?? null} next={next} />
    </AuthShell>
  );
}
