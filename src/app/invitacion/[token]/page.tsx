import type { Metadata } from "next";
import { Alert, AuthShell, Button } from "@/components/ui";
import { requireUser } from "@/lib/gate";
import { roleLabels } from "@/lib/validation";
import { acceptInvitation } from "./actions";

export const metadata: Metadata = { title: "Invitación" };

export default async function Page({ params, searchParams }: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { token } = await params;
  const { error } = await searchParams;
  const { supabase, user } = await requireUser(`/invitacion/${token}`);
  const { data } = await supabase.rpc("invitation_preview", { p_token: token });
  const inv = (data ?? [])[0] as { org_name: string; role: keyof typeof roleLabels; email_hint: string; expired: boolean } | undefined;

  if (!inv || inv.expired) {
    return (
      <AuthShell title="Invitación no disponible" subtitle="El enlace venció, ya se usó o fue revocado. Pide a tu administrador una invitación nueva.">
        <span />
      </AuthShell>
    );
  }
  return (
    <AuthShell title={`Únete a ${inv.org_name}`} subtitle={`Te invitaron como ${roleLabels[inv.role].toLowerCase()}. La invitación es para ${inv.email_hint}; entraste como ${user.email}.`}>
      <form action={acceptInvitation} className="flex flex-col gap-4">
        <input type="hidden" name="token" value={token} />
        {error && <Alert tone="error">{error}</Alert>}
        <Button>Aceptar invitación</Button>
      </form>
    </AuthShell>
  );
}
