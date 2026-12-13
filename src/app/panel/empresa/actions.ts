"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePanelAccess, canManageTeam } from "@/lib/gate";

const schema = z.object({
  legalName: z.string().trim().min(3, "Escribe el nombre o la razón social").max(160),
  docType: z.enum(["NIT", "CC", "CE", "PPT", "PAS"]),
  docNumber: z.string().trim().min(5, "Número de documento inválido").max(20),
  address: z.string().trim().min(5, "Escribe la dirección del establecimiento").max(160),
  cityCode: z.enum(["63001", "63130", "63470", "63190"]),
  phone: z.string().trim().min(10, "Teléfono inválido").max(20),
  email: z.email("Correo inválido").transform((v) => v.trim().toLowerCase()),
  chamberCertDate: z.string().optional().transform((v) => v || null),
});

export type IdentityState = { error?: string; ok?: boolean };

/** Guarda los datos (H-02). La base valida formato, permisos y que no esté en revisión. */
export async function saveIdentity(_: IdentityState, formData: FormData): Promise<IdentityState> {
  const p = schema.safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: p.error.issues[0]?.message };
  const { supabase, active } = await requirePanelAccess();
  if (!canManageTeam(active.role)) return { error: "Solo el dueño o un administrador puede editar la identidad" };
  const phone = p.data.phone.replace(/[^\d+]/g, "");
  const row = {
    legal_name: p.data.legalName, doc_type: p.data.docType, doc_number: p.data.docNumber,
    address: p.data.address, city_code: p.data.cityCode,
    phone: phone.startsWith("+") ? phone : `+57${phone}`, email: p.data.email,
    chamber_cert_date: p.data.chamberCertDate,
  };
  const { data: existing } = await supabase.from("org_identity").select("org_id").eq("org_id", active.org_id).maybeSingle();
  const { error } = existing
    ? await supabase.from("org_identity").update(row).eq("org_id", active.org_id)
    : await supabase.from("org_identity").insert({ ...row, org_id: active.org_id });
  if (error) return { error: error.message };
  revalidatePath("/panel/empresa");
  return { ok: true };
}

export async function submitIdentity(): Promise<IdentityState> {
  const { supabase, active } = await requirePanelAccess();
  const { error } = await supabase.rpc("submit_identity", { p_org: active.org_id });
  if (error) return { error: error.message };
  revalidatePath("/panel/empresa");
  revalidatePath("/panel/inventario");
  return { ok: true };
}
