import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card } from "@/components/ui";
import { canManageTeam, requirePanelAccess } from "@/lib/gate";
import { roleLabels } from "@/lib/validation";
import { InviteForm } from "./invite-form";
import { revokeInvitation } from "./actions";

export const metadata: Metadata = { title: "Equipo" };

export default async function Page() {
  const { supabase, active } = await requirePanelAccess();
  if (!canManageTeam(active.role)) redirect("/panel");

  const [{ data: members }, { data: invitations }] = await Promise.all([
    supabase.from("memberships").select("role, user_id, users(full_name, email)").eq("org_id", active.org_id),
    supabase.from("org_invitations").select("id, email, role, expires_at")
      .eq("org_id", active.org_id).is("accepted_at", null).is("revoked_at", null)
      .gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[28px] leading-9 font-bold">Equipo</h1>
      <Card>
        <h2 className="mb-3 text-xl font-semibold">Invitar a alguien</h2>
        <InviteForm canInviteAdmin={active.role === "owner"} />
      </Card>
      <Card>
        <h2 className="mb-3 text-xl font-semibold">Miembros</h2>
        <ul className="divide-y divide-borde">
          {(members ?? []).map((m) => {
            const u = m.users as unknown as { full_name: string; email: string } | null;
            return (
              <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span><strong>{u?.full_name || u?.email}</strong> <span className="text-sm text-niebla">{u?.email}</span></span>
                <span className="rounded-full bg-neutro-bg px-3 py-1 text-xs">{roleLabels[m.role as keyof typeof roleLabels]}</span>
              </li>
            );
          })}
        </ul>
      </Card>
      {(invitations ?? []).length > 0 && (
        <Card>
          <h2 className="mb-3 text-xl font-semibold">Invitaciones pendientes</h2>
          <ul className="divide-y divide-borde">
            {(invitations ?? []).map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span>{i.email} <span className="text-sm text-niebla">· {roleLabels[i.role as keyof typeof roleLabels]} · vence {new Date(i.expires_at).toLocaleString("es-CO", { timeZone: "America/Bogota" })}</span></span>
                <form action={revokeInvitation}>
                  <input type="hidden" name="id" value={i.id} />
                  <button className="min-h-11 px-2 text-sm text-err-fg underline">Revocar invitación a {i.email}</button>
                </form>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
