/** Cookie donde guardamos el enlace de invitación mientras el invitado crea su cuenta. */
export const ALLY_INVITE_COOKIE = "invitacion_aliado";

export const ALLY_TOKEN = /^[0-9a-f]{48}$/;

export const networkStatusLabels: Record<string, string> = {
  pendiente: "Solicitud en revisión",
  activo: "Activo en la red",
  suspendido: "Suspendido",
  retirado: "Fuera de la red",
};

/** Mensaje que el invitador manda desde su propio WhatsApp. */
export function allyInviteMessage(orgName: string, brandName: string, url: string) {
  return `Hola, te invito a unirte a ${brandName}, la red de aliados donde compartimos inventario de carros usados y ` +
    `cerramos ventas juntos con comisión clara. Te invita ${orgName}. Entra aquí: ${url}`;
}
