import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { wompiApiBase } from "@/lib/billing";

type Tx = {
  id: string; status: string; reference: string; amount_in_cents: number; currency: string; payment_method_type?: string;
};

/** Lee la transacción directo del API de Wompi: es la fuente de verdad. */
export async function fetchWompiTransaction(id: string): Promise<Tx | null> {
  if (!/^[0-9A-Za-z-]{6,80}$/.test(id)) return null;
  const res = await fetch(`${wompiApiBase(serverEnv.wompiEnv)}/transactions/${encodeURIComponent(id)}`, {
    headers: { accept: "application/json" }, cache: "no-store",
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { data?: Tx };
  const t = body.data;
  if (!t?.id || !t.reference || typeof t.amount_in_cents !== "number") return null;
  return t;
}

/**
 * Registra en el libro el estado de una transacción. Idempotente: la base
 * ignora un estado ya procesado. Solo guarda referencias, nunca datos del
 * medio de pago ni del pagador.
 */
export async function recordWompiTransaction(tx: Tx, eventType: string, signatureValid: boolean) {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("billing_wompi_event", {
    p_event_key: signatureValid ? `${tx.id}:${tx.status}` : `invalida:${crypto.randomUUID()}`,
    p_event_type: eventType,
    p_signature_valid: signatureValid,
    p_reference: tx.reference,
    p_tx_id: tx.id,
    p_tx_status: tx.status,
    p_amount_in_cents: tx.amount_in_cents,
    p_currency: tx.currency,
    p_method: tx.payment_method_type ?? null,
    p_payload: {
      id: tx.id, status: tx.status, reference: tx.reference, amount_in_cents: tx.amount_in_cents,
      currency: tx.currency, payment_method_type: tx.payment_method_type ?? null,
    },
  });
  if (error) throw new Error(error.message);
  return data as string;
}
