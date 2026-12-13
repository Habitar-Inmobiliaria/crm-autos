/**
 * Marca del producto. ÚNICO lugar donde vive el nombre comercial.
 *
 * "Garaje" es un nombre de trabajo sin validar ante la SIC (existe "EL GARAJE"
 * en clase 35). Para cambiarlo basta con la variable NEXT_PUBLIC_BRAND_NAME
 * (y NEXT_PUBLIC_ROOT_DOMAIN para el dominio). El script `pnpm check:brand`
 * falla si el nombre aparece escrito en cualquier otro archivo.
 */
export const brand = {
  name: process.env.NEXT_PUBLIC_BRAND_NAME || "Garaje",
  /** Dominio raíz: panel en app.<dominio>, sitios de aliados en <slug>.<dominio>. */
  rootDomain: process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost:3000",
  /** WhatsApp de soporte en formato E.164 sin "+", ej. 573001234567. */
  supportWhatsapp: process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || "",
  /** Razón social que opera la plataforma (aparece en textos legales y pie). */
  legalEntity: process.env.NEXT_PUBLIC_LEGAL_ENTITY || "[Razón social pendiente]",
} as const;

export const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
