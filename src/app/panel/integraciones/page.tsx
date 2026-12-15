import type { Metadata } from "next";
import { Alert, ButtonLink, Card } from "@/components/ui";
import { appUrl } from "@/config/brand";
import { emailConfigured } from "@/lib/email";
import { canManageTeam, requirePanelAccess } from "@/lib/gate";
import { googleConfigured } from "@/lib/integrations/google";
import { DisconnectGoogle, WhatsappForm, WhatsappTools } from "./forms";

export const metadata: Metadata = { title: "Integraciones" };

const googleMsgs: Record<string, { tone: "ok" | "error" | "aviso"; text: string }> = {
  ok: { tone: "ok", text: "Google Calendar conectado. Las citas que agendes quedarán en tu calendario." },
  cancelado: { tone: "aviso", text: "Cancelaste la conexión con Google." },
  sin_permiso_calendario: { tone: "error", text: "Desmarcaste el permiso de calendario. Sin él no podemos crear las citas; vuelve a intentarlo y déjalo marcado." },
  estado_invalido: { tone: "error", text: "La conexión expiró o no coincide. Vuelve a intentarlo." },
  no_configurado: { tone: "error", text: "La plataforma aún no tiene credenciales de Google." },
  error: { tone: "error", text: "Google no respondió como esperábamos. Intenta de nuevo." },
};

type Integrations = {
  google_email: string | null; google_connected_at: string | null; google_error: string | null;
  wa_display_phone: string | null; wa_connected_at: string | null; wa_auto_reply: boolean | null; wa_disabled: boolean | null;
};

export default async function Page({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const { google } = await searchParams;
  const { supabase, active } = await requirePanelAccess();
  const [{ data }, { data: templates }] = await Promise.all([
    supabase.rpc("my_integrations", { p_org: active.org_id }).maybeSingle<Integrations>(),
    supabase.from("whatsapp_templates").select("name, language, category, status, body").order("name"),
  ]);
  const i = data ?? ({} as Integrations);
  const waOn = !!i.wa_display_phone && !i.wa_disabled;
  const admin = canManageTeam(active.role);
  const gm = google ? googleMsgs[google] : null;

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[28px] leading-9 font-bold">Integraciones</h1>

      <Card>
        <h2 className="mb-1 text-lg font-semibold">Google Calendar (tu calendario)</h2>
        <p className="mb-3 text-sm text-grafito">
          Cada asesor conecta su propia cuenta. Solo pedimos crear y borrar eventos en tus calendarios: no leemos tu
          agenda ni tu correo. Al cliente no se le envía invitación.
        </p>
        {gm && <div className="mb-3"><Alert tone={gm.tone}>{gm.text}</Alert></div>}
        {i.google_email ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm">Conectado como <strong>{i.google_email}</strong> desde {new Date(i.google_connected_at!).toLocaleDateString("es-CO")}.</p>
            {i.google_error && <Alert tone="error">{i.google_error}</Alert>}
            <div className="flex flex-wrap gap-2">
              {i.google_error && <ButtonLink href="/api/google/conectar" prefetch={false}>Volver a conectar</ButtonLink>}
              <DisconnectGoogle />
            </div>
          </div>
        ) : googleConfigured() ? (
          <ButtonLink href="/api/google/conectar" prefetch={false}>Conectar Google Calendar</ButtonLink>
        ) : (
          <Alert tone="aviso">Falta configurar las credenciales de Google en la plataforma.</Alert>
        )}
      </Card>

      <Card>
        <h2 className="mb-1 text-lg font-semibold">Correo</h2>
        <p className="text-sm text-grafito">
          Los correos a clientes salen desde el dominio de la plataforma con tu nombre y el de tu empresa; si el
          cliente responde, la respuesta te llega a tu correo personal. Cada envío queda en la bitácora del lead.
        </p>
        {!emailConfigured() && <div className="mt-3"><Alert tone="aviso">El envío de correo aún no está activo en la plataforma.</Alert></div>}
      </Card>

      <Card>
        <h2 className="mb-1 text-lg font-semibold">WhatsApp Business (API de Meta)</h2>
        <p className="mb-3 text-sm text-grafito">
          Usa un número que NO esté en la app de WhatsApp de un celular (la API lo ocupa). Los mensajes que te escriban
          llegan a la ficha del lead. Fuera de las 24 horas siguientes al último mensaje del cliente, Meta solo permite
          plantillas aprobadas, y cada una tiene costo.
        </p>
        {waOn ? (
          <div className="mb-4 flex flex-col gap-3">
            <p className="text-sm">Conectado: <strong>{i.wa_display_phone}</strong>{i.wa_auto_reply ? " · aviso de privacidad automático activo" : ""}.</p>
            {active.role !== "solo_lectura" && <WhatsappTools />}
            <div>
              <h3 className="mb-2 text-sm font-semibold">Plantillas ({templates?.length ?? 0})</h3>
              <ul className="flex flex-col gap-1 text-sm">
                {(templates ?? []).map((t) => (
                  <li key={`${t.name}-${t.language}`} className="rounded-md border border-borde p-2">
                    <strong>{t.name}</strong> · {t.language} · {t.category === "marketing" ? "Marketing (comercial: aplica Ley 2300)" : "Utilidad"} · {t.status}
                    <p className="text-grafito">{t.body}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}
        {admin ? (
          <details open={!waOn} className="rounded-md border border-borde p-4">
            <summary className="cursor-pointer font-semibold">{waOn ? "Cambiar conexión" : "Conectar número"}</summary>
            <p className="my-3 text-sm text-grafito">
              En la app de Meta, configura el webhook con la URL <code className="break-all">{appUrl}/api/whatsapp/webhook</code>,
              el token de verificación que te dio soporte, y suscríbete al campo <code>messages</code>.
            </p>
            <WhatsappForm connected={waOn} />
          </details>
        ) : !waOn && <Alert tone="info">Pídele al dueño de la cuenta que conecte el número de WhatsApp.</Alert>}
      </Card>
    </div>
  );
}
