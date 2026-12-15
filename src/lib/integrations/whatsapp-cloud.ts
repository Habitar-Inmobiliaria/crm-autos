/**
 * WhatsApp Cloud API de Meta (directa, sin BSP). Funciones puras de parseo
 * (probadas) y llamadas HTTP. El token es de un "usuario del sistema" de la
 * cuenta de Meta del aliado; llega aquí ya descifrado y nunca sale al navegador.
 */
export type WaInbound = {
  phoneNumberId: string; from: string; name: string | null; wamid: string; at: Date;
  text: string; buttonId: string | null;
};
export type WaStatus = { wamid: string; status: "enviado" | "entregado" | "leido" | "fallido"; error: string | null };

const statusMap: Record<string, WaStatus["status"]> = { sent: "enviado", delivered: "entregado", read: "leido", failed: "fallido" };

/** IDs de los botones del aviso de privacidad (máx. 20 caracteres por título). */
export const CONSENT_BUTTONS = [
  { id: "consent_all", title: "Sí, autorizo todo", purposes: ["gestion_venta", "contacto_comercial"] },
  { id: "consent_min", title: "Solo esta consulta", purposes: ["gestion_venta"] },
  { id: "consent_no", title: "No autorizo", purposes: [] as string[] },
] as const;

const OPT_OUT = /^\s*(baja|stop|parar|no\s+m[aá]s|cancelar)\s*[.!]*\s*$/i;
export const isOptOut = (text: string) => OPT_OUT.test(text);

type Raw = Record<string, unknown>;
const arr = (v: unknown): Raw[] => (Array.isArray(v) ? (v as Raw[]) : []);
const obj = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});
const str = (v: unknown) => (typeof v === "string" ? v : "");

export function parseWebhook(payload: unknown): { inbound: WaInbound[]; statuses: WaStatus[] } {
  const inbound: WaInbound[] = [];
  const statuses: WaStatus[] = [];
  for (const entry of arr(obj(payload).entry)) {
    for (const change of arr(entry.changes)) {
      if (str(change.field) !== "messages") continue;
      const value = obj(change.value);
      const phoneNumberId = str(obj(value.metadata).phone_number_id);
      const names = new Map(arr(value.contacts).map((c) => [str(c.wa_id), str(obj(c.profile).name) || null]));
      for (const m of arr(value.messages)) {
        const type = str(m.type);
        let text = "";
        let buttonId: string | null = null;
        if (type === "text") text = str(obj(m.text).body);
        else if (type === "interactive") {
          const r = obj(obj(m.interactive).button_reply);
          buttonId = str(r.id) || null;
          text = str(r.title);
        } else if (type === "button") {
          buttonId = str(obj(m.button).payload) || null;
          text = str(obj(m.button).text);
        } else text = `[${type || "mensaje"} sin texto: ábrelo en WhatsApp]`;
        const from = str(m.from);
        inbound.push({
          phoneNumberId, from: from ? `+${from.replace(/\D/g, "")}` : "", name: names.get(from) ?? null,
          wamid: str(m.id), at: new Date(Number(str(m.timestamp)) * 1000 || Date.now()), text: text.slice(0, 4000), buttonId,
        });
      }
      for (const s of arr(value.statuses)) {
        const status = statusMap[str(s.status)];
        if (!status || !str(s.id)) continue;
        const err = arr(s.errors)[0];
        statuses.push({ wamid: str(s.id), status, error: err ? `${str(err.code) || String(err.code ?? "")} ${str(err.title)}`.trim() : null });
      }
    }
  }
  return { inbound, statuses };
}

export type WaCreds = { phoneNumberId: string; token: string; version: string };

async function post(c: WaCreds, body: Raw): Promise<string> {
  const res = await fetch(`https://graph.facebook.com/${c.version}/${c.phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...body }),
  });
  const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string; code?: number } };
  const id = json.messages?.[0]?.id;
  if (!res.ok || !id) throw new Error(json.error?.message ? `Meta ${json.error.code ?? ""}: ${json.error.message}` : `Meta HTTP ${res.status}`);
  return id;
}

const digits = (e164: string) => e164.replace(/\D/g, "");

export const sendText = (c: WaCreds, to: string, text: string) =>
  post(c, { to: digits(to), type: "text", text: { body: text.slice(0, 4096), preview_url: true } });

export const sendTemplate = (c: WaCreds, to: string, name: string, language: string, params: string[]) =>
  post(c, {
    to: digits(to), type: "template",
    template: {
      name, language: { code: language },
      ...(params.length ? { components: [{ type: "body", parameters: params.map((t) => ({ type: "text", text: t.slice(0, 200) })) }] } : {}),
    },
  });

export const sendButtons = (c: WaCreds, to: string, text: string, buttons: readonly { id: string; title: string }[]) =>
  post(c, {
    to: digits(to), type: "interactive",
    interactive: { type: "button", body: { text: text.slice(0, 1024) },
      action: { buttons: buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })) } },
  });

export type WaTemplate = { name: string; language: string; category: string; status: string; body: string; paramCount: number };

export function countParams(body: string) {
  const n = new Set([...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => m[1])).size;
  return Math.min(n, 10);
}

export async function fetchTemplates(token: string, wabaId: string, version: string): Promise<WaTemplate[]> {
  const res = await fetch(`https://graph.facebook.com/${version}/${wabaId}/message_templates?fields=name,language,category,status,components&limit=200`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = (await res.json()) as { data?: Raw[]; error?: { message: string } };
  if (!res.ok) throw new Error(json.error?.message ?? `Meta HTTP ${res.status}`);
  return arr(json.data).map((t) => {
    const body = str(arr(t.components).find((c) => str(c.type) === "BODY")?.text);
    return { name: str(t.name), language: str(t.language), category: str(t.category).toLowerCase(), status: str(t.status), body, paramCount: countParams(body) };
  }).filter((t) => t.name && ["marketing", "utility"].includes(t.category));
}
