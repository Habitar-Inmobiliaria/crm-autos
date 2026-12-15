import { z } from "zod";

export const suggestionCategories = {
  inventario: "Inventario", red: "Red de aliados", ficha_web: "Ficha y página web",
  clientes: "Clientes y ventas", reportes: "Reportes", otro: "Otro",
} as const;

export const suggestionStatus = {
  recibida: "Recibida", en_estudio: "En estudio", planeada: "Planeada", hecha: "Hecha", descartada: "Descartada",
} as const;

export const suggestionSchema = z.object({
  category: z.enum(Object.keys(suggestionCategories) as [keyof typeof suggestionCategories], "Elige un tema"),
  title: z.string().trim().min(5, "Escribe un título de al menos 5 caracteres").max(120, "Máximo 120 caracteres"),
  body: z.string().trim().min(10, "Cuéntanos un poco más (mínimo 10 caracteres)").max(2000, "Máximo 2.000 caracteres"),
});
