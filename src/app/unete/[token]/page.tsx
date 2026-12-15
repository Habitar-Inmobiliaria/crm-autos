import type { Metadata } from "next";
import { AuthShell, Button } from "@/components/ui";
import { brand } from "@/config/brand";
import { ALLY_TOKEN } from "@/lib/allies";
import { createPublicClient } from "@/lib/supabase/public";
import { continueWithInvite } from "./actions";

export const metadata: Metadata = { title: "Invitación a la red", robots: { index: false, follow: false } };

/** Página pública del enlace de invitación a aliados. No pide datos: solo explica y lleva a crear la cuenta. */
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { data } = ALLY_TOKEN.test(token)
    ? await createPublicClient().rpc("ally_invitation_preview", { p_token: token })
    : { data: null };
  const inv = ((data ?? []) as { inviter_name: string; valid: boolean }[])[0];

  if (!inv || !inv.valid) {
    return (
      <AuthShell title="Invitación no disponible" subtitle="El enlace venció, ya se usó o fue revocado. Pide a quien te invitó un enlace nuevo.">
        <span />
      </AuthShell>
    );
  }

  return (
    <AuthShell title={`${inv.inviter_name} te invita a ${brand.name}`}
      subtitle="La red de compraventas y comisionistas del Quindío para ordenar tu inventario y vender más con aliados.">
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-grafito">
        <li>Inventario ordenado con fotos y ficha lista para compartir por WhatsApp y redes.</li>
        <li>Ves los carros de tus aliados y ellos los tuyos, con comisión acordada por escrito.</li>
        <li>Tu propia página web con buscador.</li>
      </ul>
      <p className="text-sm text-grafito">
        Para entrar a la red verificamos tu identidad comercial (cédula o NIT y RUT), como lo exige la Ley 1480.
      </p>
      <form action={continueWithInvite} className="flex flex-col gap-2">
        <input type="hidden" name="token" value={token} />
        <Button>Crear mi cuenta</Button>
        <p className="text-xs text-niebla">Si ya tienes cuenta, entra con tu correo y te llevamos a la red.</p>
      </form>
    </AuthShell>
  );
}
