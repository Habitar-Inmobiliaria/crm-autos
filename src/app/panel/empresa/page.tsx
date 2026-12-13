import type { Metadata } from "next";
import { Alert, Card } from "@/components/ui";
import { canManageTeam, requirePanelAccess } from "@/lib/gate";
import { DocUpload } from "./doc-upload";
import { IdentityForm } from "./identity-form";
import { SubmitIdentity } from "./submit-button";

export const metadata: Metadata = { title: "Identificación comercial" };

export default async function Page() {
  const { supabase, active } = await requirePanelAccess();
  const [{ data: identity }, { data: org }] = await Promise.all([
    supabase.from("org_identity").select("*").eq("org_id", active.org_id).maybeSingle(),
    supabase.from("organizations").select("kyc_status").eq("id", active.org_id).single(),
  ]);
  const admin = canManageTeam(active.role);
  const status = org?.kyc_status as string;
  const locked = !admin || !!identity?.verified_at || !!identity?.submitted_at;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-[28px] leading-9 font-bold">Identificación comercial</h1>
        <p className="text-grafito">
          La ley exige mostrar quién vende en cada publicación (Ley 1480 de 2011, arts. 50 y 53). Hasta que el equipo de revisión
          verifique estos datos, tus vehículos solo pueden ser privados.
        </p>
      </div>

      {status === "verificado" && <Alert tone="ok">Identidad verificada. Ya puedes publicar en la red y en la web. Para cambiar un dato, escribe a soporte.</Alert>}
      {status === "en_revision" && <Alert tone="info">Recibimos tus datos y están en revisión. Te avisaremos cuando terminemos.</Alert>}
      {status === "rechazado" && identity?.rejection_note && (
        <Alert tone="error"><strong>Debes corregir:</strong> {identity.rejection_note}</Alert>
      )}
      {status === "suspendido" && (
        <Alert tone="error"><strong>Cuenta suspendida:</strong> {identity?.rejection_note ?? "escribe a soporte."}</Alert>
      )}
      {!admin && <Alert tone="aviso">Solo el dueño o un administrador puede editar esta información.</Alert>}

      <Card>
        <h2 className="mb-1 text-xl font-semibold">Datos del vendedor</h2>
        <p className="mb-4 text-sm text-niebla">
          Estos datos aparecen en tus fichas públicas: nombre, documento, dirección, teléfono y correo. Si eres persona natural,
          tu número de documento también será visible, porque la ley lo exige.
        </p>
        <IdentityForm disabled={locked} defaults={identity ?? {}} />
      </Card>

      {identity && (
        <Card>
          <h2 className="mb-1 text-xl font-semibold">Soportes</h2>
          <p className="mb-2 text-sm text-niebla">Privados: solo tu equipo y el equipo de revisión los ven.</p>
          <DocUpload orgId={active.org_id} purpose="rut" label="RUT" fileId={identity.rut_file_id} disabled={locked} />
          <DocUpload orgId={active.org_id} purpose="identidad" label="Documento de identidad del representante" fileId={identity.id_doc_file_id} disabled={locked} />
          <DocUpload orgId={active.org_id} purpose="camara_comercio" label="Certificado de cámara de comercio (si tienes NIT)" fileId={identity.chamber_cert_file_id} disabled={locked} />
        </Card>
      )}

      {identity && !locked && (
        <Card>
          <h2 className="mb-1 text-xl font-semibold">Enviar a revisión</h2>
          <p className="mb-3 text-sm text-niebla">Mientras esté en revisión no podrás editar. Si algo no cuadra, te diremos qué corregir.</p>
          <SubmitIdentity />
        </Card>
      )}
    </div>
  );
}
