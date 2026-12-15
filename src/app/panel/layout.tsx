import Link from "next/link";
import { cookies } from "next/headers";
import { brand } from "@/config/brand";
import { NAV_COLLAPSED_COOKIE, panelNav } from "@/config/nav";
import { PanelShell } from "@/components/panel/panel-shell";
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
  // Solo para mostrar el acceso a /staff; la puerta real es requireStaff().
  const { data: isStaff } = await supabase.rpc("is_staff");
  const manager = canManageTeam(active.role);
  const groups = panelNav
    .map((g) => ({ ...g, items: g.items.filter((it) => !it.onlyManagers || manager) }))
    .filter((g) => g.items.length > 0);
  const collapsed = (await cookies()).get(NAV_COLLAPSED_COOKIE)?.value === "1";

  return (
    <PanelShell brandName={brand.name} orgName={active.org_name} roleLabel={roleLabels[active.role]}
      groups={groups} supportHref={support} isStaff={Boolean(isStaff)} initialCollapsed={collapsed}>
      {billingWarning && (
        <div role="status" className="mb-4 rounded-md bg-dec-bg px-3 py-2.5 text-sm text-dec-fg">
          Cuenta: <strong>{billingStatusLabels[billingStatus!]}</strong>.{" "}
          {billingStatus === "en_gracia" ? "Tienes un pago vencido; paga pronto para no pasar a solo lectura." :
            "Puedes ver y exportar tus datos, pero no crear ni editar."}{" "}
          <Link className="underline" href="/panel/facturacion">Ir a facturación</Link>
        </div>
      )}
      {children}
    </PanelShell>
  );
}
