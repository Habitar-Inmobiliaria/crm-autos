import type { Metadata } from "next";
import { Alert, ButtonLink, Card } from "@/components/ui";
import { cookies } from "next/headers";
import { requirePanelAccess } from "@/lib/gate";
import { ALLY_INVITE_COOKIE } from "@/lib/allies";

export const metadata: Metadata = { title: "Panel" };

export default async function Page() {
  const { supabase, active } = await requirePanelAccess();
  const { data: org } = await supabase.from("organizations").select("kyc_status").eq("id", active.org_id).single();
  const invited = Boolean((await cookies()).get(ALLY_INVITE_COOKIE)?.value);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[28px] leading-9 font-bold">Hola 👋</h1>
      {org?.kyc_status !== "verificado" && (
        <Alert tone="aviso">
          Tu identidad comercial aún no está verificada. Puedes cargar vehículos como privados, pero para publicarlos en la red
          o en tu página la ley exige tus datos de identificación (Ley 1480, art. 53).
        </Alert>
      )}
      {invited && (
        <Card>
          <h2 className="text-xl font-semibold">Tienes una invitación a la red</h2>
          <p className="mb-3 text-grafito">Termina de entrar a la red de aliados desde la sección Aliados.</p>
          <ButtonLink href="/panel/aliados">Ir a Aliados</ButtonLink>
        </Card>
      )}
      <Card>
        <h2 className="text-xl font-semibold">Leads</h2>
        <p className="mb-3 text-grafito">Registra a quien te escribe por WhatsApp y síguelo por el embudo hasta la venta.</p>
        <ButtonLink href="/panel/leads" variant="secondary">Ir al embudo</ButtonLink>
      </Card>
      <Card>
        <h2 className="text-xl font-semibold">Contactos</h2>
        <p className="mb-3 text-grafito">
          Tu base de personas con sus autorizaciones e historial de comunicaciones. Un contacto puede tener varios leads,
          que son cada oportunidad de venta.
        </p>
        <ButtonLink href="/panel/contactos" variant="secondary">Ir a contactos</ButtonLink>
      </Card>
      <Card>
        <h2 className="text-xl font-semibold">Inventario</h2>
        <p className="mb-3 text-grafito">Carga tus vehículos con fotos y mandato para compartirlos en la red.</p>
        <ButtonLink href="/panel/inventario" variant="secondary">Ir al inventario</ButtonLink>
      </Card>
    </div>
  );
}
