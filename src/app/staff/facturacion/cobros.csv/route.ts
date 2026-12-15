import { requireStaff } from "@/lib/staff";

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Evita inyección de fórmulas al abrir en Excel.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** Libro de cobros y pagos para el contador (solo staff). */
export async function GET() {
  const { supabase } = await requireStaff();
  const { data } = await supabase.from("billing_invoices")
    .select("number, issued_at, period_start, period_end, status, plan_name, base_price_cop, extra_seats, extra_user_price_cop, adjustments_cop, subtotal_cop, iva_cop, total_cop, paid_at, dian_document_ref, organizations(display_name), billing_payments(reference, provider, method, amount_cop, status, approved_at)")
    .order("issued_at", { ascending: true });
  const header = ["cobro", "organizacion", "emitido", "desde", "hasta", "estado", "plan", "base", "cupos_extra", "precio_cupo",
    "ajustes", "subtotal", "iva", "total", "pagado_el", "documento_dian", "pagos"];
  const rows = (data ?? []).map((r) => {
    const x = r as unknown as Record<string, unknown> & { organizations: { display_name: string } | null; billing_payments: Record<string, unknown>[] };
    const pagos = x.billing_payments.map((p) => `${p.provider}/${p.method ?? ""}/${p.amount_cop}/${p.status}/${p.reference}`).join(" | ");
    return [x.number, x.organizations?.display_name, x.issued_at, x.period_start, x.period_end, x.status, x.plan_name, x.base_price_cop,
      x.extra_seats, x.extra_user_price_cop, x.adjustments_cop, x.subtotal_cop, x.iva_cop, x.total_cop, x.paid_at, x.dian_document_ref, pagos];
  });
  const csv = "﻿" + [header, ...rows].map((r) => r.map(cell).join(";")).join("\r\n");
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="cobros-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
