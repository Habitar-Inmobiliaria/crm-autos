import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { Alert, Card } from "@/components/ui";
import { appUrl, brand } from "@/config/brand";
import { ALLY_INVITE_COOKIE, ALLY_TOKEN, networkStatusLabels } from "@/lib/allies";
import { canManageTeam, requirePanelAccess } from "@/lib/gate";
import { InvitePanel, JoinButton } from "./invite-panel";
import { revokeAllyInvitation } from "./actions";

export const metadata: Metadata = { title: "Aliados" };

type Inv = { id: string; label: string | null; created_at: string; expires_at: string; accepted_at: string | null; revoked_at: string | null };

const fecha = (s: string) => new Date(s).toLocaleDateString("es-CO", { timeZone: "America/Bogota", day: "numeric", month: "short" });

/** Invitar negocios a la plataforma y gestionar el ingreso a la red. */
export default async function Page() {
  const { supabase, active } = await requirePanelAccess();
  const admin = canManageTeam(active.role);
  const token = (await cookies()).get(ALLY_INVITE_COOKIE)?.value;

  const [{ data: st }, { data: org }, { data: invs }, preview] = await Promise.all([
    supabase.rpc("my_network_status", { p_org: active.org_id }),
    supabase.from("organizations").select("kyc_status").eq("id", active.org_id).single(),
    admin
      ? supabase.from("ally_invitations").select("id, label, created_at, expires_at, accepted_at, revoked_at")
          .eq("inviter_org_id", active.org_id).order("created_at", { ascending: false }).limit(50)
      : Promise.resolve({ data: [] as Inv[] }),
    token && ALLY_TOKEN.test(token) ? supabase.rpc("ally_invitation_preview", { p_token: token }) : Promise.resolve({ data: null }),
  ]);
  const status = ((st ?? []) as { status: string; review_note: string | null }[])[0];
  const verified = org?.kyc_status === "verificado";
  const invitedBy = ((preview.data ?? []) as { inviter_name: string; valid: boolean }[]).find((p) => p.valid)?.inviter_name ?? null;
  const list = (invs ?? []) as Inv[];
  const estado = (i: Inv) =>
    i.accepted_at ? "Aceptada" : i.revoked_at ? "Revocada" : new Date(i.expires_at) < new Date() ? "Vencida" : "Abierta";

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[28px] leading-9 font-bold">Aliados</h1>

      <Card>
        <h2 className="mb-2 text-xl font-semibold">Tu lugar en la red</h2>
        {status ? (
          <div className="flex flex-col gap-2">
            <p><span className="rounded-full bg-neutro-bg px-3 py-1 text-sm font-semibold">{networkStatusLabels[status.status] ?? status.status}</span></p>
            {status.status === "pendiente" && (
              <p className="text-sm text-grafito">
                Revisamos tu solicitud. Para aprobarla tu identidad comercial debe estar verificada
                {verified ? " (ya lo está)." : <> y aún no lo está: <Link className="text-enlace underline" href="/panel/empresa">complétala aquí</Link>.</>}
              </p>
            )}
            {status.status === "activo" && (
              <p className="text-sm text-grafito">Ya ves el inventario de los aliados en <Link className="text-enlace underline" href="/panel/red">Red</Link> y ellos ven el tuyo.</p>
            )}
            {status.review_note && <Alert tone="aviso">{status.review_note}</Alert>}
            {status.status === "retirado" && admin && <JoinButton invitedBy={invitedBy} />}
          </div>
        ) : admin ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-grafito">
              En la red compartes inventario con otros negocios de Armenia y alrededores y cierran ventas juntos con comisión.
              Al pedir el ingreso usas el contrato de red que ya aceptaste.
            </p>
            {!verified && (
              <Alert tone="aviso">Puedes pedirlo ya, pero solo lo aprobamos cuando tu identidad comercial esté verificada (Ley 1480, art. 53). <Link className="underline" href="/panel/empresa">Ir a Empresa</Link></Alert>
            )}
            <JoinButton invitedBy={invitedBy} />
          </div>
        ) : (
          <p className="text-sm text-grafito">Tu organización aún no está en la red. El dueño o un administrador puede pedir el ingreso.</p>
        )}
      </Card>

      {admin && (
        <Card>
          <h2 className="mb-2 text-xl font-semibold">Invitar a otro negocio</h2>
          <p className="mb-3 text-sm text-grafito">
            Crea un enlace y mándalo desde tu WhatsApp. El invitado crea su cuenta, acepta los términos y pide entrar a la red.
          </p>
          <InvitePanel appUrl={appUrl} orgName={active.org_name} brandName={brand.name} />
        </Card>
      )}

      {admin && list.length > 0 && (
        <Card>
          <h2 className="mb-3 text-xl font-semibold">Tus invitaciones</h2>
          <ul className="divide-y divide-borde">
            {list.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span>
                  <strong>{i.label || "Sin nombre"}</strong>{" "}
                  <span className="text-sm text-niebla">· {estado(i)} · creada {fecha(i.created_at)}</span>
                </span>
                {estado(i) === "Abierta" && (
                  <form action={revokeAllyInvitation}>
                    <input type="hidden" name="id" value={i.id} />
                    <button className="min-h-11 px-2 text-sm text-err-fg underline">Revocar</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
