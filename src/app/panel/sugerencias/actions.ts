"use server";
import { revalidatePath } from "next/cache";
import { requirePanelAccess } from "@/lib/gate";
import { suggestionSchema } from "@/lib/suggestions";

export type SuggestionState = { ok?: boolean; errors?: Record<string, string> };

export async function createSuggestion(_: SuggestionState, formData: FormData): Promise<SuggestionState> {
  const parsed = suggestionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const i of parsed.error.issues) errors[String(i.path[0])] ??= i.message;
    return { errors };
  }
  const { supabase, active } = await requirePanelAccess();
  const { error } = await supabase.from("feature_suggestions").insert({ org_id: active.org_id, ...parsed.data });
  if (error) return { errors: { form: error.message } };
  revalidatePath("/panel/sugerencias");
  return { ok: true };
}
