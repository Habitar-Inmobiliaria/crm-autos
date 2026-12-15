import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Button, Card, Field, inputClass } from "@/components/ui";
import { canManageTeam, requirePanelAccess } from "@/lib/gate";
import { previousMonth } from "@/lib/accounting-export";

export const metadata: Metadata = { title: "Exportar para contabilidad" };

export default async function Page() {
  const { active } = await requirePanelAccess();
  if (!canManageTeam(active.role)) redirect("/panel");
  const { from, to } = previousMonth();

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[28px] leading-9 font-bold">Exportar para contabilidad</h1>
      <Card>
        <h2 className="mb-1 text-xl font-semibold">Comisiones de co-venta</h2>
        <p className="mb-4 text-sm text-niebla">
          Descarga las co-ventas cerradas en el rango, con el reparto de la comisión y los datos de la contraparte,
          para que tú o tu contador facturen en su propio programa.
        </p>
        <form action="/api/exportar" method="get" className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Desde"><input type="date" name="desde" defaultValue={from} required className={inputClass} /></Field>
          <Field label="Hasta" hint="Máximo un año"><input type="date" name="hasta" defaultValue={to} required className={inputClass} /></Field>
          <div className="flex gap-2">
            <Button name="formato" value="xlsx">Descargar Excel</Button>
            <Button name="formato" value="csv" variant="secondary">Descargar CSV</Button>
          </div>
        </form>
      </Card>
      <Card>
        <h2 className="mb-2 text-lg font-semibold">Antes de facturar</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>{"Este archivo es un apoyo, no una factura. La factura la expides tú desde tu programa de facturación electrónica, y eres responsable de su contenido, impuestos y envío a la DIAN."}</li>
          <li>Revisa los valores contra el contrato de co-venta antes de facturar.</li>
          <li>El archivo trae datos de identificación de la contraparte. Guárdalo solo donde lo necesites y compártelo únicamente con tu contador.</li>
          <li>Cada descarga queda registrada.</li>
        </ul>
      </Card>
    </div>
  );
}
