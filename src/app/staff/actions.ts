"use server";
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/staff";

const UUID = /^[0-9a-f-]{36}$/i;

export async function reviewIdentity(formData: FormData) {
  const org = String(formData.get("org") ?? "");
  const decision = String(formData.get("decision") ?? "");
  if (!UUID.test(org) || !["aprobar", "rechazar"].includes(decision)) return;
  const { supabase } = await requireStaff();
  const { error } = await supabase.rpc("staff_review_identity", {
    p_org: org, p_approve: decision === "aprobar", p_note: String(formData.get("note") ?? "") || null,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/staff");
}

export async function suspendOrg(formData: FormData) {
  const org = String(formData.get("org") ?? "");
  if (!UUID.test(org)) return;
  const { supabase } = await requireStaff();
  const { error } = await supabase.rpc("staff_suspend_org", { p_org: org, p_note: String(formData.get("note") ?? "") });
  if (error) throw new Error(error.message);
  revalidatePath("/staff");
}

export async function reviewNetwork(formData: FormData) {
  const org = String(formData.get("org") ?? "");
  const decision = String(formData.get("decision") ?? "");
  if (!UUID.test(org) || !["aprobar", "rechazar"].includes(decision)) return;
  const { supabase } = await requireStaff();
  const { error } = await supabase.rpc("staff_review_network", {
    p_org: org, p_approve: decision === "aprobar", p_note: String(formData.get("note") ?? "") || null,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/staff");
}
