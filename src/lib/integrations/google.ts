import "server-only";
import { appUrl } from "@/config/brand";
import { serverEnv } from "@/lib/env";

/**
 * Google Calendar con OAuth por usuario.
 * Alcance mínimo: crear y editar eventos SOLO en calendarios propios
 * (calendar.events.owned, sensible pero NO restringido: no exige auditoría CASA).
 * No se lee Gmail ni el resto del calendario. Política de datos de usuario de
 * Google, "Uso limitado": los datos solo sirven para agendar la cita.
 */
export const GOOGLE_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar.events.owned"];
export const googleRedirectUri = () => `${appUrl}/api/google/callback`;
export const googleConfigured = () => !!(serverEnv.googleClientId && serverEnv.googleClientSecret);

export function googleAuthUrl(state: string, codeChallenge: string) {
  const p = new URLSearchParams({
    client_id: serverEnv.googleClientId,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

type TokenResponse = { access_token: string; expires_in: number; refresh_token?: string; scope: string; id_token?: string };

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: serverEnv.googleClientId, client_secret: serverEnv.googleClientSecret, ...body }),
  });
  const json = (await res.json()) as TokenResponse & { error?: string };
  if (!res.ok) throw new GoogleError(json.error ?? `HTTP ${res.status}`);
  return json;
}

export class GoogleError extends Error {
  /** invalid_grant = el usuario revocó el acceso o el token venció: hay que reconectar. */
  get needsReconnect() { return this.message === "invalid_grant"; }
}

export const exchangeCode = (code: string, verifier: string) =>
  tokenRequest({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: googleRedirectUri() });

export const refreshAccessToken = (refreshToken: string) =>
  tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });

/** El id_token viene directo de Google por TLS en el intercambio: basta leerlo. */
export function emailFromIdToken(idToken?: string): string | null {
  if (!idToken) return null;
  try {
    const payload = JSON.parse(atob(idToken.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload.email_verified ? String(payload.email) : null;
  } catch { return null; }
}

export async function revokeToken(token: string) {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST" }).catch(() => {});
}

export type CalendarEvent = { summary: string; description: string; location?: string; start: Date; end: Date };

export async function createCalendarEvent(accessToken: string, ev: CalendarEvent): Promise<string> {
  const res = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=none", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      summary: ev.summary,
      description: ev.description,
      location: ev.location || undefined,
      start: { dateTime: ev.start.toISOString(), timeZone: "America/Bogota" },
      end: { dateTime: ev.end.toISOString(), timeZone: "America/Bogota" },
      // Sin invitados: no se le envían datos del cliente a Google como asistente.
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 60 }] },
      visibility: "private",
    }),
  });
  const json = (await res.json()) as { id?: string; error?: { message: string } };
  if (!res.ok || !json.id) throw new GoogleError(json.error?.message ?? `HTTP ${res.status}`);
  return json.id;
}

export async function deleteCalendarEvent(accessToken: string, eventId: string) {
  const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=none`, {
    method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok && res.status !== 404 && res.status !== 410) throw new GoogleError(`HTTP ${res.status}`);
}
