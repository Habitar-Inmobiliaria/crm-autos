import { cookies } from "next/headers";
import { brand } from "@/config/brand";
import { NAV_COLLAPSED_COOKIE, panelNav } from "@/config/nav";
import { PanelShell } from "@/components/panel/panel-shell";
import { requirePanelAccess, canManageTeam } from "@/lib/gate";
import { roleLabels } from "@/lib/validation";
import { waLink } from "@/lib/whatsapp";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const { active, user, supabase } = await requirePanelAccess();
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
      {children}
    </PanelShell>
  );
}
