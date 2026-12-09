import type { Metadata } from "next";
import { Alert, Card } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";

export const metadata: Metadata = { title: "Panel" };

export default async function Page() {
  const { supabase, active } = await requirePanelAccess();
  const { data: org } = await supabase.from("organizations").select("kyc_status").eq("id", active.org_id).single();
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[28px] leading-9 font-bold">Hola 👋</h1>
      {org?.kyc_status !== "verificado" && (
        <Alert tone="aviso">
          Tu identidad comercial aún no está verificada. Puedes cargar vehículos como privados, pero para publicarlos en la red
          o en tu página la ley exige tus datos de identificación (Ley 1480, art. 53).
        </Alert>
      )}
      <Card>
        <h2 className="text-xl font-semibold">Inventario</h2>
        <p className="text-grafito">Aquí vas a cargar tus vehículos. Llega en la próxima entrega.</p>
      </Card>
    </div>
  );
}
