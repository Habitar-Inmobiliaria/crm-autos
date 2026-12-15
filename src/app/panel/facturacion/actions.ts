"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { appUrl } from "@/config/brand";
import { requirePanelAccess, canManageTeam } from "@/lib/gate";
import { serverEnv } from "@/lib/env";
import { billingDbError, integritySignature, wompiCheckoutUrl } from "@/lib/billing";

const UUID = /^[0-9a-f-]{36}$/i;
const back = (msg: string, tone: "error" | "ok" = "error") =>
  redirect(`/panel/facturacion?${tone}=${encodeURIComponent(msg)}`);

export async function setExtraSeats(formData: FormData) {
  const n = Number(formData.get("extra"));
  if (!Number.isInteger(n) || n < 0 || n > 500) back("Cantidad de cupos inválida");
  const { supabase, active } = await requirePanelAccess();
  const { error } = await supabase.rpc("billing_set_extra_seats", { p_org: active.org_id, p_extra: n });
  if (error) back(billingDbError(error.message));
  revalidatePath("/panel/facturacion");
  back("Cupos actualizados", "ok");
}

export async function setCancel(formData: FormData) {
  const cancel = formData.get("cancel") === "si";
  if (cancel && formData.get("confirm") !== "on") back("Marca la casilla para confirmar la cancelación");
  const { supabase, active } = await requirePanelAccess();
  const { error } = await supabase.rpc("billing_set_cancel", { p_org: active.org_id, p_cancel: cancel });
  if (error) back(billingDbError(error.message));
  revalidatePath("/panel/facturacion");
  back(cancel ? "Cancelación programada para el final del periodo pagado" : "Tu suscripción sigue activa", "ok");
}

/** Abre el intento de pago y envía al checkout de Wompi (PSE, tarjeta o Nequi). */
export async function payInvoice(formData: FormData) {
  const invoice = String(formData.get("invoice") ?? "");
  if (!UUID.test(invoice)) back("Cobro inválido");
  if (!serverEnv.wompiPublicKey || !serverEnv.wompiIntegritySecret) back("El pago en línea aún no está activo. Escríbenos por WhatsApp.");
  const { supabase, active, user } = await requirePanelAccess();
  if (!canManageTeam(active.role)) back("Solo el dueño o un administrador pueden pagar");
  const { data, error } = await supabase.rpc("billing_create_checkout", { p_invoice: invoice });
  if (error) back(billingDbError(error.message));
  const row = (data as { reference: string; amount_cop: number }[] | null)?.[0];
  if (!row) back("No se pudo iniciar el pago");
  const cents = row!.amount_cop * 100;
  const signature = await integritySignature(row!.reference, cents, "COP", serverEnv.wompiIntegritySecret);
  redirect(wompiCheckoutUrl({
    publicKey: serverEnv.wompiPublicKey, reference: row!.reference, amountInCents: cents, signature,
    redirectUrl: `${appUrl}/panel/facturacion`, email: user.email ?? undefined,
  }));
}
