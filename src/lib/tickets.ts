import { z } from "zod";

/** Tipos y estados de ticket. Deben coincidir con app.ticket_kind y app.ticket_status. */
export const ticketKindLabels = {
  traspaso: "Traspaso",
  documentacion: "Documentación",
  peritaje: "Peritaje",
  tramite_transito: "Trámite de tránsito",
  otro: "Otro",
} as const;
export type TicketKind = keyof typeof ticketKindLabels;

export const ticketStatusLabels = {
  abierto: "Abierto",
  en_curso: "En curso",
  esperando_tercero: "Esperando a un tercero",
  resuelto: "Resuelto",
  cancelado: "Cancelado",
} as const;
export type TicketStatus = keyof typeof ticketStatusLabels;
export const OPEN_STATUSES: TicketStatus[] = ["abierto", "en_curso", "esperando_tercero"];

export const thirdPartyLabels = {
  tramitador: "Tramitador",
  perito: "Perito o CDA",
  organismo_transito: "Organismo de tránsito",
  notaria: "Notaría",
  otro: "Otro",
} as const;

export const itemStatusLabels = { pendiente: "Pendiente", hecho: "Hecho", no_aplica: "No aplica" } as const;
export type ItemStatus = keyof typeof itemStatusLabels;

/** Plantilla por defecto de cada tipo (código en app.ticket_templates). */
export const templateCodeByKind: Record<TicketKind, string | null> = {
  traspaso: "traspaso",
  documentacion: "documentacion_ingreso",
  peritaje: "peritaje",
  tramite_transito: "tramite_transito",
  otro: null,
};

/** Aviso de responsabilidad que acompaña cada ticket. */
export const TICKET_DISCLAIMER =
  "Este ticket es una herramienta de seguimiento interno. La plataforma no radica, no paga ni responde por el resultado del trámite: lo hacen las partes, su tramitador o el organismo de tránsito.";
export const PERITAJE_DISCLAIMER =
  "El informe de peritaje es responsabilidad de quien lo firma. Compártelo como documento de un tercero, nunca como una verificación de la plataforma.";

const uuid = z.string().regex(/^[0-9a-f-]{36}$/i, "Identificador inválido");
const optionalUuid = z.union([z.literal(""), uuid]).transform((v) => v || null);
const optionalText = (max: number) =>
  z.string().trim().max(max, `Máximo ${max} caracteres`).transform((v) => v || null);

export const newTicketSchema = z.object({
  vehicleId: uuid,
  kind: z.enum(Object.keys(ticketKindLabels) as [TicketKind, ...TicketKind[]]),
  title: z.string().trim().min(3, "Escribe un título de al menos 3 letras").max(140, "Máximo 140 caracteres"),
  leadId: optionalUuid,
  assignedTo: optionalUuid,
  dueOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida")]).transform((v) => v || null),
});

export const ticketUpdateSchema = z.object({
  status: z.enum(Object.keys(ticketStatusLabels) as [TicketStatus, ...TicketStatus[]]),
  assignedTo: optionalUuid,
  dueOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida")]).transform((v) => v || null),
  thirdPartyKind: z.union([z.literal(""), z.enum(Object.keys(thirdPartyLabels) as [string, ...string[]])]).transform((v) => v || null),
  thirdPartyName: optionalText(140),
  closeNote: optionalText(2000),
});

/** Traduce los errores de la base a un mensaje para la persona. */
export function ticketDbError(e: { code?: string; message: string }): string {
  if (e.code === "42501") return "Tu rol no permite hacer este cambio";
  const known = [
    "Hay requisitos obligatorios pendientes",
    "Hay ítems marcados como hechos sin soporte adjunto",
    "Un peritaje debe indicar quién lo realizó (perito o empresa)",
    "El ticket está cerrado: reábrelo para editarlo",
    "El ticket está cerrado: reábrelo para cambiar la lista",
    "El responsable debe ser miembro de la organización con permiso de escritura",
    "El lead no pertenece a esta organización",
    "El vehículo no pertenece a esta organización",
  ];
  return known.find((k) => e.message.includes(k)) ?? "No se pudo guardar. Intenta de nuevo.";
}

/** ¿Está vencido? Compara fechas en Colombia, no en UTC. */
export function isOverdue(dueOn: string | null, status: string, today = todayBogota()): boolean {
  return !!dueOn && OPEN_STATUSES.includes(status as TicketStatus) && dueOn < today;
}

export function todayBogota(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(now);
}
