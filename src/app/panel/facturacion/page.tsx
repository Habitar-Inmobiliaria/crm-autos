import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Button, Card, inputClass } from "@/components/ui";
import { requirePanelAccess, canManageTeam } from "@/lib/gate";
import { billingStatusLabels, formatCop, invoiceStatusLabels, ivaText, paymentMethodLabels, paymentStatusLabels, type BillingStatus } from "@/lib/billing";
import { fetchWompiTransaction, recordWompiTransaction } from "@/lib/wompi-server";
import { payInvoice, setCancel, setExtraSeats } from "./actions";

export const metadata: Metadata = { title: "Facturación" };

type Billing = {
  plan_code: string; extra_seats: number; status: BillingStatus; trial_ends_at: string | null; paid_through: string | null;
  cancel_at_period_end: boolean;
  billing_plans: { name: string; base_price_cop: number; included_users: number; extra_user_price_cop: number; period_months: number };
};
type Invoice = {
  id: string; number: string; period_start: string; period_end: string; total_cop: number; iva_cop: number; status: string;
  due_at: string; base_price_cop: number; extra_seats: number; extra_user_price_cop: number; adjustments_cop: number;
  billing_payments: { reference: string; method: string | null; amount_cop: number; status: string; created_at: string }[];
};

const day = (s: string | null) => (s ? new Date(s).toLocaleDateString("es-CO", { timeZone: "America/Bogota" }) : "—");

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, active } = await requirePanelAccess();

  // Regreso desde Wompi: se confirma contra su API (el aviso firmado también llega por webhook).
  let returning: string | null = null;
  if (sp.id) {
    const tx = await fetchWompiTransaction(sp.id).catch(() => null);
    if (tx) {
      await recordWompiTransaction(tx, "redirect", true).catch(() => null);
      returning = tx.status === "APPROVED" ? "Pago aprobado. ¡Gracias!" :
        tx.status === "PENDING" ? "Tu pago está en proceso. Te avisaremos cuando el banco lo confirme." :
        "El pago no se aprobó. Puedes intentarlo de nuevo.";
    }
  }

  const [{ data: b }, { data: settings }, { data: usage }] = await Promise.all([
    supabase.from("org_billing").select("*, billing_plans(name, base_price_cop, included_users, extra_user_price_cop, period_months)")
      .eq("org_id", active.org_id).maybeSingle(),
    supabase.from("billing_settings").select("*").maybeSingle(),
    supabase.rpc("org_seat_usage", { p_org: active.org_id }),
  ]);
  const billing = b as Billing | null;
  const seats = (usage as { included: number; extra: number; cap: number; members: number; pending_invites: number }[] | null)?.[0];
  const manager = canManageTeam(active.role);
  const isOwner = active.role === "owner";

  let invoices: Invoice[] = [];
  if (manager) {
    const { data } = await supabase.from("billing_invoices")
      .select("id, number, period_start, period_end, total_cop, iva_cop, status, due_at, base_price_cop, extra_seats, extra_user_price_cop, adjustments_cop, billing_payments(reference, method, amount_cop, status, created_at)")
      .eq("org_id", active.org_id).order("issued_at", { ascending: false }).limit(24);
    invoices = (data ?? []) as Invoice[];
  }

  if (!billing) return <p className="text-niebla">Esta cuenta no tiene plan asignado.</p>;
  const plan = billing.billing_plans;
  const open = invoices.filter((i) => i.status === "pendiente" || i.status === "vencido");

  return (
    <main className="flex flex-col gap-6">
      <h1 className="text-[28px] leading-9 font-bold">Facturación</h1>
      {returning && <Alert tone="info">{returning}</Alert>}
      {sp.error && <Alert tone="error">{sp.error}</Alert>}
      {sp.ok && <Alert tone="ok">{sp.ok}</Alert>}

      <Card>
        <p className="text-sm text-niebla">Plan</p>
        <p className="text-xl font-semibold">{plan.name} · {formatCop(plan.base_price_cop)} / {plan.period_months === 1 ? "mes" : `${plan.period_months} meses`}</p>
        <p className="text-sm text-grafito">
          Incluye {plan.included_users} usuarios. Usuario adicional: {formatCop(plan.extra_user_price_cop)} por periodo.
          {settings && <> {ivaText(settings)}.</>}
        </p>
        <p className="mt-2">Estado: <strong>{billingStatusLabels[billing.status]}</strong>
          {billing.status === "prueba" && <> hasta el {day(billing.trial_ends_at)}</>}
          {billing.paid_through && <> · Pagado hasta el {day(billing.paid_through)}</>}
        </p>
        {billing.cancel_at_period_end && <Alert tone="aviso">Cancelación programada al terminar el periodo pagado. Tus datos se conservan y puedes exportarlos.</Alert>}
      </Card>

      {seats && (
        <Card>
          <h2 className="text-lg font-semibold">Usuarios</h2>
          <p className="text-sm text-grafito">
            Usas {seats.members + seats.pending_invites} de {seats.cap} cupos ({seats.members} miembros y {seats.pending_invites} invitaciones pendientes).
            {" "}<Link className="text-enlace underline" href="/panel/equipo">Ver equipo</Link>
          </p>
          {isOwner ? (
            <form action={setExtraSeats} className="mt-3 flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Cupos adicionales
                <input name="extra" type="number" min={0} max={500} defaultValue={billing.extra_seats} className={`${inputClass} w-32`} />
              </label>
              <Button variant="secondary">Guardar cupos</Button>
              <p className="w-full text-xs text-niebla">
                Un cupo nuevo queda activo de inmediato y su valor proporcional se suma a tu siguiente cobro. Si quitas cupos, el cambio
                no devuelve dinero del periodo en curso.
              </p>
            </form>
          ) : <p className="mt-2 text-sm text-niebla">Solo el dueño de la cuenta compra o quita cupos.</p>}
        </Card>
      )}

      {manager && (
        <Card>
          <h2 className="text-lg font-semibold">Cobros</h2>
          {invoices.length === 0 && <p className="text-niebla">Aún no tienes cobros.</p>}
          <ul className="mt-2 flex flex-col divide-y divide-borde">
            {invoices.map((i) => (
              <li key={i.id} className="flex flex-col gap-1 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span><strong>{i.number}</strong> · {day(i.period_start)} a {day(i.period_end)}</span>
                  <span className="font-semibold">{formatCop(i.total_cop)} · {invoiceStatusLabels[i.status] ?? i.status}</span>
                </div>
                <p className="text-xs text-niebla">
                  Plan {formatCop(i.base_price_cop)}{i.extra_seats > 0 && <> + {i.extra_seats} cupo(s) × {formatCop(i.extra_user_price_cop)}</>}
                  {i.adjustments_cop !== 0 && <> + ajustes {formatCop(i.adjustments_cop)}</>}
                  {i.iva_cop > 0 && <> · IVA {formatCop(i.iva_cop)}</>} · Vence {day(i.due_at)}
                </p>
                {i.billing_payments.length > 0 && (
                  <p className="text-xs text-grafito">
                    {i.billing_payments.map((p) => `${paymentMethodLabels[p.method ?? ""] ?? "Pago en línea"} ${formatCop(p.amount_cop)}: ${paymentStatusLabels[p.status] ?? p.status}`).join(" · ")}
                  </p>
                )}
                {(i.status === "pendiente" || i.status === "vencido") && (
                  <form action={payInvoice}>
                    <input type="hidden" name="invoice" value={i.id} />
                    <Button>Pagar con PSE, tarjeta o Nequi</Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
          {open.length > 0 && <p className="mt-2 text-xs text-niebla">El pago se hace en la página segura de Wompi. No guardamos datos de tu tarjeta ni de tu cuenta bancaria.</p>}
        </Card>
      )}

      {isOwner && billing.status !== "cancelada" && (
        <Card>
          <h2 className="text-lg font-semibold">Cancelar suscripción</h2>
          {billing.cancel_at_period_end ? (
            <form action={setCancel}>
              <input type="hidden" name="cancel" value="no" />
              <Button variant="secondary">Mantener mi suscripción</Button>
            </form>
          ) : (
            <form action={setCancel} className="flex flex-col gap-2">
              <input type="hidden" name="cancel" value="si" />
              <p className="text-sm text-grafito">
                Puedes cancelar cuando quieras, sin penalidad. El servicio sigue hasta el final del periodo pagado. Después la cuenta queda
                en solo exportación y tus datos se conservan {settings?.retention_months ?? 12} meses; te avisaremos antes de borrarlos.
              </p>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirm" /> Entiendo y quiero cancelar</label>
              <div><Button variant="secondary">Cancelar al final del periodo</Button></div>
            </form>
          )}
        </Card>
      )}
    </main>
  );
}
