import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/ui";
import { requireUser, type Membership } from "@/lib/gate";
import { OnboardingForm } from "./onboarding-form";

export const metadata: Metadata = { title: "Crea tu cuenta" };

export default async function Page() {
  const { supabase } = await requireUser("/bienvenida");
  const { data } = await supabase.rpc("my_memberships");
  if (((data ?? []) as Membership[]).length > 0) redirect("/panel");
  return (
    <AuthShell title="Crea tu negocio" subtitle="Con esto armamos tu panel. Tus datos legales (NIT, RUT) se piden después, antes de publicar en la red.">
      <OnboardingForm />
    </AuthShell>
  );
}
