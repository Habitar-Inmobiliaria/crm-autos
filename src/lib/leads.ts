import { z } from "zod";
import { cities } from "./cities";
import { mobileCoSchema } from "./validation";
import { vehicleClasses } from "./vehicles";

/** Orden del embudo acordado (15 dic 2026). Las etapas se pueden saltar. */
export const stages = [
  "nuevo", "contactado", "buscando", "cita", "negociacion", "financiacion", "separado", "vendido", "perdido",
] as const;
export type Stage = (typeof stages)[number];

export const stageLabels: Record<Stage, string> = {
  nuevo: "Nuevo",
  contactado: "Contactado",
  buscando: "Buscándole carro",
  cita: "Cita",
  negociacion: "Negociación",
  financiacion: "Financiación",
  separado: "Separado",
  vendido: "Vendido",
  perdido: "Perdido",
};

/** Etapas que se muestran como columnas del tablero (las cerradas van aparte). */
export const openStages = stages.filter((s) => s !== "vendido" && s !== "perdido");

export const sourceLabels = {
  whatsapp: "WhatsApp",
  llamada: "Llamada",
  presencial: "En persona",
  web: "Web",
  email: "Correo",
  sms: "SMS",
} as const;
export type Source = keyof typeof sourceLabels;

export const financingStatusLabels = {
  por_radicar: "Por radicar",
  radicada: "Radicada",
  aprobada: "Aprobada",
  negada: "Negada",
  desistida: "Desistida",
} as const;

/** Finalidades que el titular autoriza. Deben coincidir con app.valid_consent_purposes(). */
export const purposeLabels = {
  gestion_venta: "Atender su solicitud y gestionar la compra",
  contacto_comercial: "Enviarle ofertas de vehículos",
  compartir_con_aliados: "Compartir lo que busca con aliados de la red",
  compartir_con_financiera: "Enviar sus datos a entidades de financiación",
} as const;
export type Purpose = keyof typeof purposeLabels;

export const lostReasons = [
  "Compró en otro lado", "No le alcanzó el presupuesto", "Le negaron el crédito",
  "No contestó más", "Solo estaba averiguando", "Otro",
];

/**
 * Busca la referencia del carro en el primer mensaje del cliente.
 * La ficha pública manda "…que vi en https://…/v/abcd2345" o "/vehiculo/<uuid>".
 */
export function parseVehicleRef(text: string | null | undefined): { shareCode?: string; vehicleId?: string } {
  if (!text) return {};
  const share = text.match(/\/v\/([2-9a-z]{8})(?![2-9a-z])/i);
  if (share) return { shareCode: share[1].toLowerCase() };
  const veh = text.match(/\/vehiculo\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (veh) return { vehicleId: veh[1].toLowerCase() };
  return {};
}

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().transform((v) => (v ? v : undefined));

export const newLeadSchema = z.object({
  fullName: optionalText(120),
  phone: mobileCoSchema,
  source: z.enum(Object.keys(sourceLabels) as [Source, ...Source[]], { message: "Elige cómo llegó" }),
  vehicleId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  firstMessage: optionalText(2000),
  note: optionalText(2000),
});

/** Criterios de búsqueda: sin datos personales, porque pueden ir a la red. */
export const wantsSchema = z.object({
  tipo: z.enum(Object.keys(vehicleClasses) as [string, ...string[]]).optional().or(z.literal("").transform(() => undefined)),
  marca: optionalText(60),
  anio_min: z.coerce.number().int().min(1950).max(2100).optional().or(z.literal("").transform(() => undefined)),
  precio_max: z.coerce.number().int().positive().optional().or(z.literal("").transform(() => undefined)),
  ciudad: z.string().refine((c) => c in cities, "Ciudad inválida").optional().or(z.literal("").transform(() => undefined)),
  notas: optionalText(300),
}).transform((w) => Object.fromEntries(Object.entries(w).filter(([, v]) => v !== undefined)));

export type Wants = { tipo?: string; marca?: string; anio_min?: number; precio_max?: number; ciudad?: string; notas?: string };

export function wantsSummary(w: Wants | null | undefined): string {
  if (!w) return "";
  const parts = [
    w.tipo ? (vehicleClasses as Record<string, string>)[w.tipo] ?? w.tipo : undefined, w.marca,
    w.anio_min ? `${w.anio_min} en adelante` : undefined,
    w.precio_max ? `hasta $${new Intl.NumberFormat("es-CO").format(w.precio_max)}` : undefined,
    w.ciudad ? cities[w.ciudad] ?? w.ciudad : undefined,
  ].filter(Boolean);
  return parts.join(" · ");
}

/**
 * Aviso de privacidad corto para enviar por WhatsApp antes de guardar datos
 * (Decreto 1377 de 2013, art. 15, hoy DUR 1074 de 2015). El texto definitivo
 * debe validarlo el abogado; este es el mínimo: responsable, finalidades,
 * derechos y dónde leer la política.
 */
export function privacyNotice(opts: { orgName: string; policyUrl: string; purposes: Purpose[] }) {
  const fines = opts.purposes.map((p) => `• ${purposeLabels[p]}`).join("\n");
  return (
    `Hola, antes de seguir te cuento cómo tratamos tus datos. ${opts.orgName} será responsable de tu nombre y teléfono, ` +
    `que usaremos para:\n${fines}\n\n` +
    `Puedes conocer, actualizar, rectificar o pedir que borremos tus datos cuando quieras respondiendo a este chat. ` +
    `Política completa: ${opts.policyUrl}\n\n` +
    `¿Nos autorizas? Responde SÍ para continuar.`
  );
}

export function daysSince(iso: string, now = Date.now()) {
  return Math.floor((now - new Date(iso).getTime()) / 86_400_000);
}

export function isOverdue(iso: string | null | undefined, now = Date.now()) {
  return !!iso && new Date(iso).getTime() < now;
}

export const blockReasons: Record<string, string> = {
  canal_no_autorizado: "el cliente no autorizó este canal para ofertas",
  sin_autorizacion_habeas_data: "el cliente no autorizó recibir ofertas",
  domingo_o_festivo: "no se envían ofertas domingos ni festivos",
  fuera_de_horario_sabado: "los sábados solo de 8:00 a. m. a 3:00 p. m.",
  fuera_de_horario: "entre semana solo de 7:00 a. m. a 7:00 p. m.",
  limite_semanal_canal: "ya se le envió una oferta por este canal en los últimos 7 días",
  limite_semanal: "ya se le envió una oferta en los últimos 7 días (por cualquier canal)",
};

/** Mensajes de error de la base en lenguaje del asesor. */
export function leadDbError(e: { code?: string; message: string }): string {
  if (e.code === "42501") return "Tu rol no permite hacer este cambio";
  if (e.code === "P2300") {
    const reason = e.message.split(": ").pop() ?? "";
    return `No se puede registrar como oferta enviada (Ley 2300): ${blockReasons[reason] ?? reason}`;
  }
  if (e.code === "P0001" || e.code === "P1581" || e.code === "22023") return e.message;
  return "No pudimos guardar. Intenta de nuevo o escribe a soporte.";
}
