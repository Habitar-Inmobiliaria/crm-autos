"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/staff";

const UUID = /^[0-9a-f-]{36}$/i;
const KINDS = ["compraventa", "comisionista", "concesionario_usados"];
const STATUSES = ["fundador", "prueba", "al_dia", "en_gracia", "solo_lectura", "suspendida", "cancelada"];
const done = (msg: string, tone: "ok" | "error" = "ok") => {
  revalidatePath("/staff/facturacion");
  redirect(`/staff/facturacion?${tone}=${encodeURIComponent(msg)}`);
};
const int = (v: FormDataEntryValue | null) => {
  const n = Number(String(v ?? "").replace(/[.\s$]/g, ""));
  return Number.isInteger(n) ? n : NaN;
};

export async function savePlan(formData: FormData) {
  const kinds = formData.getAll("kinds").map(String).filter((k) => KINDS.includes(k));
  const { supabase } = await requireStaff();
  const { error } = await supabase.rpc("staff_upsert_plan", {
    p_code: String(formData.get("code") ?? ""), p_name: String(formData.get("name") ?? ""),
    p_base: int(formData.get("base")), p_included: int(formData.get("included")), p_extra_price: int(formData.get("extra")),
    p_period_months: int(formData.get("period")), p_kinds: kinds, p_active: formData.get("active") === "on",
    p_description: String(formData.get("description") ?? "") || null,
  });
  if (error) done(error.message, "error");
  done("Plan guardado. Los cobros ya emitidos conservan su precio.");
}

export async function saveSettings(formData: FormData) {
  const rate = Number(String(formData.get("iva_rate") ?? "0").replace(",", ".")) / 100;
  const { supabase } = await requireStaff();
  const { error } = await supabase.rpc("staff_update_billing_settings", {
    p_trial_days: int(formData.get("trial_days")), p_due_days: int(formData.get("due_days")),
    p_grace_days: int(formData.get("grace_days")), p_suspend_after_days: int(formData.get("suspend_after_days")),
    p_retention_months: int(formData.get("retention_months")), p_iva_rate: rate,
    p_prices_include_iva: formData.get("prices_include_iva") === "on", p_iva_label: String(formData.get("iva_label") ?? ""),
  });
  if (error) done(error.message, "error");
  done("Parámetros guardados");
}

export async function setOrgBilling(formData: FormData) {
  const org = String(formData.get("org") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!UUID.test(org) || !STATUSES.includes(status)) done("Datos inválidos", "error");
  const trial = String(formData.get("trial_ends") ?? "");
  const { supabase } = await requireStaff();
  const { error } = await supabase.rpc("staff_set_org_billing", {
    p_org: org, p_plan: String(formData.get("plan") ?? ""), p_status: status,
    p_trial_ends_at: trial ? `${trial}T23:59:59-05:00` : null, p_note: String(formData.get("note") ?? ""),
  });
  if (error) done(error.message, "error");
  done("Organización actualizada");
}

export async function issueInvoice(formData: FormData) {
  const org = String(formData.get("org") ?? "");
  const start = String(formData.get("period_start") ?? "");
  if (!UUID.test(org) || !/^\d{4}-\d{2}-\d{2}$/.test(start)) done("Datos inválidos", "error");
  const { supabase } = await requireStaff();
  const { error } = await supabase.rpc("billing_issue_invoice", { p_org: org, p_period_start: start });
  if (error) done(error.message, "error");
  done("Cobro emitido");
}

export async function recordManualPayment(formData: FormData) {
  const invoice = String(formData.get("invoice") ?? "");
  if (!UUID.test(invoice)) done("Cobro inválido", "error");
  const { supabase } = await requireStaff();
  const { error } = await supabase.rpc("staff_record_manual_payment", {
    p_invoice: invoice, p_amount: int(formData.get("amount")), p_method: String(formData.get("method") ?? ""),
    p_note: String(formData.get("note") ?? ""),
  });
  if (error) done(error.message, "error");
  done("Pago registrado");
}

export async function voidInvoice(formData: FormData) {
  const invoice = String(formData.get("invoice") ?? "");
  if (!UUID.test(invoice)) done("Cobro inválido", "error");
  const { supabase } = await requireStaff();
  const { error } = await supabase.rpc("staff_void_invoice", { p_invoice: invoice, p_reason: String(formData.get("reason") ?? "") });
  if (error) done(error.message, "error");
  done("Cobro anulado");
}

export async function addAdjustment(formData: FormData) {
  const org = String(formData.get("org") ?? "");
  if (!UUID.test(org)) done("Organización inválida", "error");
  const { supabase } = await requireStaff();
  const { error } = await supabase.rpc("staff_add_adjustment", {
    p_org: org, p_amount: int(formData.get("amount")), p_reason: String(formData.get("reason") ?? ""),
  });
  if (error) done(error.message, "error");
  done("Ajuste guardado para el siguiente cobro");
}

export async function refreshAll() {
  const { supabase } = await requireStaff();
  const { data, error } = await supabase.rpc("staff_billing_refresh_all");
  if (error) done(error.message, "error");
  done(`Estados recalculados (${data ?? 0} organizaciones)`);
}
