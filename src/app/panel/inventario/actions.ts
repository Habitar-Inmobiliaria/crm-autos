"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePanelAccess } from "@/lib/gate";
import { toRow, vehicleSchema } from "@/lib/vehicles";

export type VehicleFormState = { errors?: Record<string, string> };

function parse(formData: FormData) {
  const parsed = vehicleSchema.safeParse(Object.fromEntries(formData));
  if (parsed.success) return { data: parsed.data };
  const errors: Record<string, string> = {};
  for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message;
  return { errors };
}

function dbError(e: { code?: string; message: string }): VehicleFormState {
  if (e.code === "23505") return { errors: { plate: "Ya tienes un vehículo activo con esa placa" } };
  if (e.code === "42501") return { errors: { form: "Tu rol no permite editar el inventario" } };
  return { errors: { form: e.message } };
}

export async function createVehicle(_: VehicleFormState, formData: FormData): Promise<VehicleFormState> {
  const p = parse(formData);
  if (!p.data) return { errors: p.errors };
  const { supabase, user, active } = await requirePanelAccess();
  const { data, error } = await supabase.from("vehicles")
    .insert({ ...toRow(p.data), org_id: active.org_id, responsible_user_id: user.id, status: "borrador", visibility: "privada" })
    .select("id").single();
  if (error) return dbError(error);
  revalidatePath("/panel/inventario");
  redirect(`/panel/inventario/${data.id}?nuevo=1`);
}

export async function updateVehicle(id: string, _: VehicleFormState, formData: FormData): Promise<VehicleFormState> {
  const p = parse(formData);
  if (!p.data) return { errors: p.errors };
  const { supabase } = await requirePanelAccess();
  const { data, error } = await supabase.from("vehicles").update(toRow(p.data)).eq("id", id).select("id");
  if (error) return dbError(error);
  if (!data?.length) return { errors: { form: "No tienes permiso para editar este vehículo" } };
  revalidatePath(`/panel/inventario/${id}`);
  revalidatePath("/panel/inventario");
  return {};
}

/** Cambio rápido de estado o visibilidad desde la tarjeta (H-08). La base valida el art. 53. */
export async function setVehicleState(id: string, field: "status" | "visibility", value: string): Promise<{ error?: string }> {
  const allowed = {
    status: ["borrador", "disponible", "separado", "vendido", "retirado"],
    visibility: ["privada", "red", "publica"],
  };
  if (!allowed[field].includes(value)) return { error: "Valor inválido" };
  const { supabase } = await requirePanelAccess();
  const { data, error } = await supabase.from("vehicles").update({ [field]: value }).eq("id", id).select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "No tienes permiso para cambiar este vehículo" };
  revalidatePath("/panel/inventario");
  revalidatePath(`/panel/inventario/${id}`);
  return {};
}

export async function deletePhoto(vehicleId: string, mediaId: string): Promise<{ error?: string }> {
  const { supabase } = await requirePanelAccess();
  const { data, error } = await supabase.from("vehicle_media").delete().eq("id", mediaId).eq("vehicle_id", vehicleId).select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "No tienes permiso para borrar esta foto" };
  revalidatePath(`/panel/inventario/${vehicleId}`);
  return {};
}

/** Enlace corto para compartir por WhatsApp (H-10). La base valida publicación, red e identidad. */
export async function createShareLink(vehicleId: string, mode: "con_marca" | "en_blanco"): Promise<{ code?: string; error?: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(vehicleId) || !["con_marca", "en_blanco"].includes(mode)) return { error: "Datos inválidos" };
  const { supabase, active } = await requirePanelAccess();
  const { data, error } = await supabase.rpc("create_share_link", { p_org: active.org_id, p_vehicle: vehicleId, p_mode: mode });
  if (error) return { error: error.message };
  return { code: data as string };
}
