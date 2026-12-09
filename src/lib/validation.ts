import { z } from "zod";

/** Placa colombiana de carro: 3 letras + 3 caracteres (la última puede ser letra en motos). */
export const plateSchema = z
  .string()
  .transform((v) => v.toUpperCase().replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^[A-Z]{3}[0-9]{2}[0-9A-Z]$/, "Placa inválida"));

/** Celular colombiano en E.164: +57 3XXXXXXXXX. Acepta espacios y sin +57. */
export const mobileCoSchema = z
  .string()
  .transform((v) => v.replace(/[\s()-]/g, ""))
  .transform((v) => (v.startsWith("+57") ? v : v.startsWith("57") && v.length === 12 ? `+${v}` : `+57${v}`))
  .pipe(z.string().regex(/^\+573[0-9]{9}$/, "Celular inválido: usa un número móvil colombiano"));

/** Subdominio del aliado. Misma regla que app.slug_is_valid en la base. */
export const slugSchema = z
  .string()
  .transform((v) => v.trim().toLowerCase())
  .pipe(
    z
      .string()
      .regex(/^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$/, "Usa de 3 a 40 letras, números o guiones")
      .refine((v) => !v.includes("--"), "No uses dos guiones seguidos"),
  );

export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export const orgKinds = {
  compraventa: "Compraventa",
  comisionista: "Comisionista independiente",
  concesionario_usados: "Concesionario de usados",
} as const;

export const roleLabels = {
  owner: "Dueño",
  admin: "Administrador",
  asesor: "Asesor",
  solo_lectura: "Solo lectura",
} as const;
