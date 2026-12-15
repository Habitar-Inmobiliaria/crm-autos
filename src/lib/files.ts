/**
 * Reglas de archivos, sin dependencias de Cloudflare para poder probarlas.
 * El tipo se decide por los primeros bytes (firma), no por la extensión
 * ni por lo que diga el navegador.
 */
export type Purpose = "foto" | "mandato" | "peritaje" | "documento_tramite" | IdentityPurpose;
/** Soportes que se suben a un ítem de ticket (por /api/tickets/soporte, nunca por /api/archivos). */
export const TICKET_PURPOSES = ["documento_tramite", "peritaje"] as const;
export type TicketPurpose = (typeof TICKET_PURPOSES)[number];
export type IdentityPurpose = "rut" | "camara_comercio" | "identidad";
export const IDENTITY_PURPOSES: IdentityPurpose[] = ["rut", "camara_comercio", "identidad"];

const LIMITS: Record<Purpose, { maxBytes: number; types: Sniffed[] }> = {
  // Las fotos llegan ya comprimidas desde el navegador (≤1600 px, WebP).
  foto: { maxBytes: 3 * 1024 * 1024, types: ["image/webp", "image/jpeg", "image/png"] },
  mandato: { maxBytes: 10 * 1024 * 1024, types: ["application/pdf", "image/jpeg", "image/png", "image/webp"] },
  peritaje: { maxBytes: 10 * 1024 * 1024, types: ["application/pdf"] },
  documento_tramite: { maxBytes: 10 * 1024 * 1024, types: ["application/pdf", "image/jpeg", "image/png", "image/webp"] },
  rut: { maxBytes: 10 * 1024 * 1024, types: ["application/pdf", "image/jpeg", "image/png", "image/webp"] },
  camara_comercio: { maxBytes: 10 * 1024 * 1024, types: ["application/pdf", "image/jpeg", "image/png", "image/webp"] },
  identidad: { maxBytes: 10 * 1024 * 1024, types: ["application/pdf", "image/jpeg", "image/png", "image/webp"] },
};

export type Sniffed = "image/webp" | "image/jpeg" | "image/png" | "application/pdf";

export function sniffMime(bytes: Uint8Array): Sniffed | null {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return "image/webp";
  if (b.length >= 5 && ascii(b, 0, 5) === "%PDF-") return "application/pdf";
  return null;
}

function ascii(b: Uint8Array, from: number, to: number) {
  return String.fromCharCode(...b.slice(from, to));
}

export function validateUpload(purpose: string, bytes: Uint8Array):
  { ok: true; purpose: Purpose; mime: Sniffed } | { ok: false; error: string } {
  if (!(purpose in LIMITS)) return { ok: false, error: "Tipo de archivo no permitido" };
  const rule = LIMITS[purpose as Purpose];
  if (bytes.length === 0) return { ok: false, error: "El archivo está vacío" };
  if (bytes.length > rule.maxBytes) return { ok: false, error: `El archivo supera ${Math.round(rule.maxBytes / 1048576)} MB` };
  const mime = sniffMime(bytes);
  if (!mime || !rule.types.includes(mime)) return { ok: false, error: "Formato no permitido" };
  return { ok: true, purpose: purpose as Purpose, mime };
}

const EXT: Record<Sniffed, string> = {
  "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf",
};

/** Llave en R2: org/<org>/<propósito>/<uuid>.<ext>. Nunca incluye la placa ni nombres. */
export function storageKey(orgId: string, purpose: Purpose, id: string, mime: Sniffed) {
  return `org/${orgId}/${purpose}/${id}.${EXT[mime]}`;
}

/** Guía de 8 ángulos (H-06). El orden es el de la ficha. */
export const PHOTO_ANGLES = [
  { code: "frente_34", label: "Frente 3/4", tip: "Esquina delantera, se ve frente y lado" },
  { code: "lateral", label: "Lateral", tip: "Costado completo, de rueda a rueda" },
  { code: "trasera_34", label: "Trasera 3/4", tip: "Esquina trasera" },
  { code: "interior", label: "Interior", tip: "Desde la puerta del conductor" },
  { code: "tablero", label: "Tablero", tip: "Con el kilometraje visible y el carro encendido" },
  { code: "silleteria", label: "Silletería trasera", tip: "Puesto de atrás completo" },
  { code: "motor", label: "Motor", tip: "Capó abierto" },
  { code: "baul", label: "Baúl", tip: "Baúl abierto y vacío" },
] as const;

export const MIN_PHOTOS = 8;
