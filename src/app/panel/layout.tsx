import Link from "next/link";
import { brand } from "@/config/brand";
import { requirePanelAccess, canManageTeam } from "@/lib/gate";
import { roleLabels } from "@/lib/validation";
import { waLink } from "@/lib/whatsapp";
import { billingStatusLabels, type BillingStatus } from "@/lib/billing";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const { active, user, supabase } = await requirePanelAccess();
  const { data: billing } = await supabase.from("org_billing").select("status").eq("org_id", active.org_id).maybeSingle();
  const billingStatus = (billing?.status ?? null) as BillingStatus | null;
  const billingWarning = billingStatus && ["en_gracia", "solo_lectura", "suspendida", "cancelada"].includes(billingStatus);
  const support = brand.supportWhatsapp
    ? waLink(`Hola, soy ${user.email} de ${active.org_name} y necesito ayuda con ${brand.name}.`, brand.supportWhatsapp)
    : null;

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 bg-asfalto text-white">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3">
          <Link href="/panel" className="font-titulo text-lg font-bold">{brand.name}<span className="text-senal">.</span></Link>
          <nav className="flex flex-1 items-center gap-1 overflow-x-auto text-sm whitespace-nowrap">
            <Link href="/panel" className="rounded-md px-3 py-2 hover:bg-white/10">Inicio</Link>
            <Link href="/panel/leads" className="rounded-md px-3 py-2 hover:bg-white/10">Leads</Link>
            <Link href="/panel/contactos" className="rounded-md px-3 py-2 hover:bg-white/10">Contactos</Link>
            <Link href="/panel/inventario" className="rounded-md px-3 py-2 hover:bg-white/10">Inventario</Link>
            <Link href="/panel/tickets" className="rounded-md px-3 py-2 hover:bg-white/10">Trámites</Link>
            <Link href="/panel/red" className="rounded-md px-3 py-2 hover:bg-white/10">Red</Link>
            <Link href="/panel/estadisticas" className="rounded-md px-3 py-2 hover:bg-white/10">Estadísticas</Link>
            <Link href="/panel/aliados" className="rounded-md px-3 py-2 hover:bg-white/10">Aliados</Link>
            <Link href="/panel/empresa" className="rounded-md px-3 py-2 hover:bg-white/10">Empresa</Link>
            {canManageTeam(active.role) && <Link href="/panel/equipo" className="rounded-md px-3 py-2 hover:bg-white/10">Equipo</Link>}
            <Link href="/panel/facturacion" className="rounded-md px-3 py-2 hover:bg-white/10">Facturación</Link>
          </nav>
          <form action="/auth/salir" method="post">
            <button className="min-h-11 rounded-md px-3 text-sm hover:bg-white/10">Salir</button>
          </form>
        </div>
      </header>
      <div className="mx-auto max-w-5xl px-4 py-6">
        <p className="mb-4 text-sm text-niebla">
          {active.org_name} · {roleLabels[active.role]}
          {support && <> · <a className="text-enlace underline" href={support} target="_blank" rel="noopener">Soporte por WhatsApp</a></>}
          {" · "}<Link className="text-enlace underline" href="/panel/sugerencias">Sugerir una funcionalidad</Link>
        </p>
        {billingWarning && (
          <div role="status" className="mb-4 rounded-md bg-dec-bg px-3 py-2.5 text-sm text-dec-fg">
            Cuenta: <strong>{billingStatusLabels[billingStatus!]}</strong>.{" "}
            {billingStatus === "en_gracia" ? "Tienes un pago vencido; paga pronto para no pasar a solo lectura." :
              "Puedes ver y exportar tus datos, pero no crear ni editar."}{" "}
            <Link className="underline" href="/panel/facturacion">Ir a facturación</Link>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
