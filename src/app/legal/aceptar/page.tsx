import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/ui";
import { activeMembership } from "@/lib/gate";
import { AcceptForm } from "./accept-form";

export const metadata: Metadata = { title: "Documentos legales" };

const titles: Record<string, string> = {
  terminos_saas: "Términos y condiciones del servicio",
  politica_datos: "Política de tratamiento de datos personales",
  contrato_transmision: "Contrato de transmisión de datos (somos tu Encargado)",
  contrato_red_aliados: "Contrato de la red de aliados",
};

export default async function Page() {
  const { supabase, active } = await activeMembership();
  if (!active) redirect("/bienvenida");
  if (active.needs_mfa) redirect("/seguridad/mfa");
  const { data: docs, error } = await supabase.rpc("pending_legal_documents", { p_org: active.org_id });
  if (error) throw error;
  if (!docs?.length) redirect("/panel");

  const items = (docs as { id: string; kind: string; version: string; body_markdown: string }[]).map((d) => ({
    id: d.id,
    title: titles[d.kind] ?? d.kind,
    version: d.version,
    body: d.body_markdown,
    isDraft: d.version.includes("borrador"),
  }));

  return (
    <AuthShell title="Antes de empezar" subtitle={`Lee y acepta estos documentos para usar el panel de ${active.org_name}. Guardamos la versión, la fecha y la IP como constancia.`}>
      <AcceptForm items={items} />
    </AuthShell>
  );
}
