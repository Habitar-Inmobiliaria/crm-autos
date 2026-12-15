/**
 * Cobro de suscripciones: etiquetas, formato y firma de Wompi.
 * Las funciones de firma no tocan secretos por sí mismas: los recibe el
 * servidor desde variables de entorno (nunca llegan al navegador).
 */

export type BillingStatus =
  | "fundador" | "prueba" | "al_dia" | "en_gracia" | "solo_lectura" | "suspendida" | "cancelada";

export const billingStatusLabels: Record<BillingStatus, string> = {
  fundador: "Fundador (sin cobro)",
  prueba: "En prueba",
  al_dia: "Al día",
  en_gracia: "Pago vencido (en gracia)",
  solo_lectura: "Solo lectura",
  suspendida: "Suspendida",
  cancelada: "Cancelada",
};

export const invoiceStatusLabels: Record<string, string> = {
  pendiente: "Pendiente", pagado: "Pagado", vencido: "Vencido", anulado: "Anulado",
};

export const paymentStatusLabels: Record<string, string> = {
  pendiente: "En proceso", aprobado: "Aprobado", rechazado: "Rechazado", anulado: "Anulado", error: "Error",
};

export const paymentMethodLabels: Record<string, string> = {
  PSE: "PSE", CARD: "Tarjeta", NEQUI: "Nequi", BANCOLOMBIA_TRANSFER: "Botón Bancolombia",
  BANCOLOMBIA_QR: "QR Bancolombia", TRANSFERENCIA: "Transferencia", EFECTIVO: "Efectivo", OTRO: "Otro",
};

/** Estados en los que el aliado puede crear y editar. Igual que app.org_is_writable. */
export function isWritable(status: BillingStatus | null | undefined) {
  return !status || ["fundador", "prueba", "al_dia", "en_gracia"].includes(status);
}

export function formatCop(value: number) {
  return new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(value);
}

/** Texto del IVA que acompaña todo precio publicado. */
export function ivaText(s: { iva_rate: number; prices_include_iva: boolean; iva_label: string }) {
  if (Number(s.iva_rate) === 0) return s.iva_label;
  const pct = `${Math.round(Number(s.iva_rate) * 10000) / 100} %`;
  return s.prices_include_iva ? `IVA del ${pct} incluido` : `Más IVA del ${pct}`;
}

async function sha256(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Firma de integridad del checkout: SHA256(referencia + monto en centavos + moneda + secreto). */
export function integritySignature(reference: string, amountInCents: number, currency: string, secret: string) {
  return sha256(`${reference}${amountInCents}${currency}${secret}`);
}

/** Lee una ruta tipo "transaction.amount_in_cents" dentro de data. */
function pick(data: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) =>
    acc && typeof acc === "object" ? (acc as Record<string, unknown>)[key] : undefined, data);
}

/** Comparación en tiempo constante para no filtrar la firma por tiempos. */
export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type WompiEvent = {
  event?: string;
  data?: { transaction?: { id?: string; status?: string; reference?: string; amount_in_cents?: number; currency?: string; payment_method_type?: string } };
  signature?: { properties?: string[]; checksum?: string };
  timestamp?: number;
  sent_at?: string;
};

/**
 * Verifica el aviso de Wompi: SHA256 de los valores que indica
 * signature.properties (en orden), más timestamp, más el secreto de eventos.
 * Las propiedades se leen de cada aviso: Wompi advierte que pueden cambiar.
 */
export async function verifyWompiEvent(event: WompiEvent, eventsSecret: string, headerChecksum?: string | null) {
  const props = event.signature?.properties;
  const checksum = (headerChecksum || event.signature?.checksum || "").toLowerCase();
  if (!Array.isArray(props) || props.length === 0 || !checksum || typeof event.timestamp !== "number") return false;
  const values = props.map((p) => pick(event.data, p));
  if (values.some((v) => v === undefined || v === null)) return false;
  const expected = await sha256(values.map(String).join("") + String(event.timestamp) + eventsSecret);
  return safeEqual(expected, checksum);
}

export type WompiEnv = "sandbox" | "production";

export function wompiApiBase(env: WompiEnv) {
  return env === "production" ? "https://production.wompi.co/v1" : "https://sandbox.wompi.co/v1";
}

export function wompiCheckoutUrl(p: {
  publicKey: string; reference: string; amountInCents: number; signature: string; redirectUrl: string; email?: string;
}) {
  const q = new URLSearchParams({
    "public-key": p.publicKey,
    currency: "COP",
    "amount-in-cents": String(p.amountInCents),
    reference: p.reference,
    "signature:integrity": p.signature,
    "redirect-url": p.redirectUrl,
  });
  if (p.email) q.set("customer-data:email", p.email);
  return `https://checkout.wompi.co/p/?${q.toString()}`;
}

/** Mensajes de la base que conviene mostrar tal cual al aliado. */
export function billingDbError(message: string) {
  if (/Solo el dueño/.test(message)) return "Solo el dueño de la cuenta, con verificación en dos pasos, puede hacer esto.";
  return message.replace(/^.*?ERROR:\s*/, "");
}
