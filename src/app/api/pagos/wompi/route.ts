import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env";
import { verifyWompiEvent, type WompiEvent } from "@/lib/billing";
import { fetchWompiTransaction, recordWompiTransaction } from "@/lib/wompi-server";

/**
 * Avisos (webhook) de Wompi. Orden de defensa:
 * 1. Firma SHA256 con el secreto de eventos, comparada en tiempo constante.
 * 2. La transacción se relee en el API de Wompi y se usa ESA versión.
 * 3. La base compara referencia, monto y moneda con el cobro, y es
 *    idempotente (transacción + estado).
 * Responde 200 a lo ya procesado para que Wompi no reintente.
 */
export async function POST(request: NextRequest) {
  if (!serverEnv.wompiEventsSecret) return NextResponse.json({ error: "Pagos no configurados" }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 64_000) return NextResponse.json({ error: "Aviso demasiado grande" }, { status: 413 });

  let event: WompiEvent;
  try { event = JSON.parse(raw) as WompiEvent; } catch { return NextResponse.json({ error: "JSON inválido" }, { status: 400 }); }
  const txFromEvent = event.data?.transaction;
  if (event.event !== "transaction.updated" || !txFromEvent?.id) return NextResponse.json({ ok: true, ignored: true });

  const valid = await verifyWompiEvent(event, serverEnv.wompiEventsSecret, request.headers.get("x-event-checksum"));
  if (!valid) {
    // Se deja rastro sin tocar ningún pago.
    await recordWompiTransaction({
      id: String(txFromEvent.id), status: String(txFromEvent.status ?? ""), reference: String(txFromEvent.reference ?? ""),
      amount_in_cents: Number(txFromEvent.amount_in_cents ?? 0), currency: String(txFromEvent.currency ?? ""),
    }, String(event.event), false).catch(() => null);
    return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  }

  const tx = await fetchWompiTransaction(String(txFromEvent.id));
  // Si el API no responde, 500 para que Wompi reintente más tarde.
  if (!tx) return NextResponse.json({ error: "No se pudo confirmar la transacción" }, { status: 500 });
  try {
    const result = await recordWompiTransaction(tx, String(event.event), true);
    return NextResponse.json({ ok: true, result });
  } catch {
    return NextResponse.json({ error: "No se pudo registrar" }, { status: 500 });
  }
}
