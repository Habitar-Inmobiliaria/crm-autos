import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Button, Card, inputClass } from "@/components/ui";
import { requireStaff } from "@/lib/staff";
import { billingStatusLabels, formatCop, invoiceStatusLabels, ivaText, type BillingStatus } from "@/lib/billing";
import { addAdjustment, issueInvoice, recordManualPayment, refreshAll, saveSettings, savePlan, setOrgBilling, voidInvoice } from "./actions";

export const metadata: Metadata = { title: "Facturación (staff)" };

type Plan = { code: string; name: string; description: string | null; base_price_cop: number; included_users: number;
  extra_user_price_cop: number; period_months: number; default_for_kinds: string[]; is_active: boolean };
type Org = { org_id: string; display_name: string; kind: string; plan_code: string; status: BillingStatus; trial_ends_at: string | null;
  paid_through: string | null; cancel_at_period_end: boolean; included_users: number; extra_seats: number; members: number;
  monthly_cop: number; open_balance_cop: number; oldest_due_at: string | null };
type Inv = { id: string; number: string; org_id: string; period_start: string; total_cop: number; status: string; due_at: string;
  organizations: { display_name: string } | null };

const KINDS: Record<string, string> = { compraventa: "Compraventa", comisionista: "Comisionista", concesionario_usados: "Concesionario de usados" };
const day = (s: string | null) => (s ? s.slice(0, 10) : "—");
const small = `${inputClass} py-2`;

function PlanForm({ p }: { p?: Plan }) {
  return (
    <form action={savePlan} className="grid gap-2 sm:grid-cols-3">
      <label className="text-sm">Código<input name="code" defaultValue={p?.code} readOnly={!!p} required pattern="[a-z0-9_]{2,40}" className={small} /></label>
      <label className="text-sm">Nombre<input name="name" defaultValue={p?.name} required className={small} /></label>
      <label className="text-sm">Precio base (COP)<input name="base" type="number" min={0} defaultValue={p?.base_price_cop} required className={small} /></label>
      <label className="text-sm">Usuarios incluidos<input name="included" type="number" min={1} defaultValue={p?.included_users ?? 3} required className={small} /></label>
      <label className="text-sm">Precio usuario adicional (COP)<input name="extra" type="number" min={0} defaultValue={p?.extra_user_price_cop} required className={small} /></label>
      <label className="text-sm">Periodo
        <select name="period" defaultValue={p?.period_months ?? 1} className={small}>
          <option value={1}>Mensual</option><option value={3}>Trimestral</option><option value={6}>Semestral</option><option value={12}>Anual</option>
        </select>
      </label>
      <fieldset className="text-sm sm:col-span-2"><legend>Plan por defecto para</legend>
        {Object.entries(KINDS).map(([k, v]) => (
          <label key={k} className="mr-3 inline-flex items-center gap-1"><input type="checkbox" name="kinds" value={k} defaultChecked={p?.default_for_kinds.includes(k)} /> {v}</label>
        ))}
      </fieldset>
      <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={p?.is_active ?? true} /> Activo</label>
      <label className="text-sm sm:col-span-3">Descripción (opcional)<input name="description" defaultValue={p?.description ?? ""} maxLength={400} className={small} /></label>
      <div><Button variant="secondary">{p ? "Guardar plan" : "Crear plan"}</Button></div>
    </form>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireStaff();
  const [{ data: plansData }, { data: s }, { data: orgsData }, { data: invData }] = await Promise.all([
    supabase.from("billing_plans").select("*").order("base_price_cop"),
    supabase.from("billing_settings").select("*").maybeSingle(),
    supabase.rpc("staff_billing_overview"),
    supabase.from("billing_invoices").select("id, number, org_id, period_start, total_cop, status, due_at, organizations(display_name)")
      .in("status", ["pendiente", "vencido"]).order("due_at"),
  ]);
  const plans = (plansData ?? []) as Plan[];
  const orgs = (orgsData ?? []) as Org[];
  const invoices = (invData ?? []) as unknown as Inv[];
  const mrr = orgs.filter((o) => ["al_dia", "en_gracia"].includes(o.status)).reduce((a, o) => a + o.monthly_cop, 0);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-6">
      <p className="text-sm"><Link className="text-enlace underline" href="/staff">← Revisión de staff</Link></p>
      <h1 className="text-[28px] leading-9 font-bold">Facturación</h1>
      {sp.error && <Alert tone="error">{sp.error}</Alert>}
      {sp.ok && <Alert tone="ok">{sp.ok}</Alert>}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p>Ingreso mensual recurrente (al día y en gracia): <strong>{formatCop(mrr)}</strong> ·
            {" "}{orgs.length} organizaciones · {invoices.length} cobros abiertos</p>
          <div className="flex gap-2">
            <form action={refreshAll}><Button variant="secondary">Recalcular estados</Button></form>
            <a className="inline-flex min-h-11 items-center rounded-md border border-borde-fuerte px-4 font-semibold" href="/staff/facturacion/cobros.csv">Exportar CSV</a>
          </div>
        </div>
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Planes</h2>
        <Alert tone="aviso">Un cambio de precio aplica a los cobros nuevos. Avisa a los aliados con 30 días de anticipación antes de cobrar el precio nuevo.</Alert>
        {plans.map((p) => (
          <details key={p.code} className="rounded-lg border border-borde bg-superficie p-4">
            <summary className="cursor-pointer">
              <strong>{p.name}</strong> · {formatCop(p.base_price_cop)} · {p.included_users} usuarios · adicional {formatCop(p.extra_user_price_cop)}
              {!p.is_active && " · inactivo"}
            </summary>
            <div className="mt-3"><PlanForm p={p} /></div>
          </details>
        ))}
        <details className="rounded-lg border border-dashed border-borde bg-superficie p-4">
          <summary className="cursor-pointer">Nuevo plan</summary>
          <div className="mt-3"><PlanForm /></div>
        </details>
      </section>

      {s && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-semibold">Parámetros</h2>
          <Card>
            <form action={saveSettings} className="grid gap-2 sm:grid-cols-3">
              <label className="text-sm">Días de prueba<input name="trial_days" type="number" min={0} max={180} defaultValue={s.trial_days} className={small} /></label>
              <label className="text-sm">Días para pagar un cobro<input name="due_days" type="number" min={0} max={60} defaultValue={s.invoice_due_days} className={small} /></label>
              <label className="text-sm">Días de gracia<input name="grace_days" type="number" min={0} max={60} defaultValue={s.grace_days} className={small} /></label>
              <label className="text-sm">Suspender después de (días vencido)<input name="suspend_after_days" type="number" min={1} max={180} defaultValue={s.suspend_after_days} className={small} /></label>
              <label className="text-sm">Conservar datos tras suspender (meses)<input name="retention_months" type="number" min={1} max={120} defaultValue={s.retention_months} className={small} /></label>
              <label className="text-sm">IVA (%)<input name="iva_rate" type="number" step="0.01" min={0} max={30} defaultValue={Number(s.iva_rate) * 100} className={small} /></label>
              <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="prices_include_iva" defaultChecked={s.prices_include_iva} /> Los precios incluyen IVA</label>
              <label className="text-sm sm:col-span-2">Texto del IVA cuando es 0 %<input name="iva_label" defaultValue={s.iva_label} className={small} /></label>
              <p className="text-xs text-niebla sm:col-span-3">Así lo verá el aliado: “{ivaText(s)}”. Confirma con el contador si la suscripción está excluida de IVA (art. 476 num. 21 ET) antes de cobrar.</p>
              <div><Button variant="secondary">Guardar parámetros</Button></div>
            </form>
          </Card>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Cobros abiertos</h2>
        {invoices.length === 0 && <p className="text-niebla">No hay cobros pendientes.</p>}
        {invoices.map((i) => (
          <details key={i.id} className="rounded-lg border border-borde bg-superficie p-4">
            <summary className="cursor-pointer">
              <strong>{i.number}</strong> · {i.organizations?.display_name} · {formatCop(i.total_cop)} · {invoiceStatusLabels[i.status]} · vence {day(i.due_at)}
            </summary>
            <form action={recordManualPayment} className="mt-3 grid gap-2 sm:grid-cols-3">
              <input type="hidden" name="invoice" value={i.id} />
              <label className="text-sm">Monto (COP)<input name="amount" type="number" min={1} defaultValue={i.total_cop} className={small} /></label>
              <label className="text-sm">Medio
                <select name="method" className={small}><option value="TRANSFERENCIA">Transferencia</option><option value="EFECTIVO">Efectivo</option><option value="OTRO">Otro</option></select>
              </label>
              <label className="text-sm">Detalle (banco, fecha, comprobante)<input name="note" required minLength={5} className={small} /></label>
              <div><Button variant="secondary">Registrar pago manual</Button></div>
            </form>
            <form action={voidInvoice} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="invoice" value={i.id} />
              <label className="text-sm">Motivo de anulación<input name="reason" required minLength={5} className={small} /></label>
              <Button variant="secondary">Anular cobro</Button>
            </form>
          </details>
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Organizaciones</h2>
        {orgs.map((o) => (
          <details key={o.org_id} className="rounded-lg border border-borde bg-superficie p-4">
            <summary className="cursor-pointer">
              <strong>{o.display_name}</strong> · {billingStatusLabels[o.status]} · {o.plan_code} · {o.members}/{o.included_users + o.extra_seats} usuarios
              {o.open_balance_cop > 0 && <> · debe {formatCop(o.open_balance_cop)}</>}
              {o.cancel_at_period_end && " · cancela al final del periodo"}
            </summary>
            <p className="mt-2 text-sm text-grafito">
              Pagado hasta {day(o.paid_through)} · Prueba hasta {day(o.trial_ends_at)} · Cobro mensual {formatCop(o.monthly_cop)}
            </p>
            <form action={issueInvoice} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="org" value={o.org_id} />
              <label className="text-sm">Inicio del periodo<input name="period_start" type="date" defaultValue={o.paid_through ?? today} className={small} /></label>
              <Button>Emitir cobro</Button>
            </form>
            <form action={setOrgBilling} className="mt-3 grid gap-2 sm:grid-cols-4">
              <input type="hidden" name="org" value={o.org_id} />
              <label className="text-sm">Plan
                <select name="plan" defaultValue={o.plan_code} className={small}>{plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select>
              </label>
              <label className="text-sm">Estado
                <select name="status" defaultValue={o.status} className={small}>
                  {Object.entries(billingStatusLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="text-sm">Fin de la prueba<input name="trial_ends" type="date" defaultValue={o.trial_ends_at?.slice(0, 10) ?? ""} className={small} /></label>
              <label className="text-sm">Motivo (queda en auditoría)<input name="note" required minLength={5} className={small} /></label>
              <div><Button variant="secondary">Guardar cambios</Button></div>
            </form>
            <form action={addAdjustment} className="mt-3 flex flex-wrap items-end gap-2">
              <input type="hidden" name="org" value={o.org_id} />
              <label className="text-sm">Ajuste al siguiente cobro (COP, negativo = descuento)<input name="amount" type="number" required className={small} /></label>
              <label className="text-sm">Motivo<input name="reason" required minLength={3} className={small} /></label>
              <Button variant="secondary">Agregar ajuste</Button>
            </form>
          </details>
        ))}
      </section>
    </main>
  );
}
