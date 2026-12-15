import type { Metadata } from "next";
import { Card } from "@/components/ui";
import { brand } from "@/config/brand";
import { requirePanelAccess } from "@/lib/gate";
import { suggestionCategories, suggestionStatus } from "@/lib/suggestions";
import { SuggestionForm } from "./suggestion-form";

export const metadata: Metadata = { title: "Sugerir una funcionalidad" };

type Row = { id: string; category: keyof typeof suggestionCategories; title: string; status: keyof typeof suggestionStatus; staff_note: string | null; created_at: string };

export default async function Page() {
  const { supabase, active } = await requirePanelAccess();
  const { data } = await supabase.from("feature_suggestions")
    .select("id, category, title, status, staff_note, created_at")
    .eq("org_id", active.org_id).order("created_at", { ascending: false }).limit(50);
  const rows = (data ?? []) as Row[];

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[28px] leading-9 font-bold">Sugerir una funcionalidad</h1>
      <Card><SuggestionForm brandName={brand.name} /></Card>
      {rows.length > 0 && (
        <Card>
          <h2 className="mb-3 text-xl font-semibold">Sugerencias de tu equipo</h2>
          <ul className="divide-y divide-borde">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-1 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>{r.title}</strong>
                  <span className="rounded-full bg-neutro-bg px-3 py-1 text-xs">{suggestionStatus[r.status]}</span>
                </div>
                <span className="text-sm text-niebla">
                  {suggestionCategories[r.category]} · {new Date(r.created_at).toLocaleDateString("es-CO", { timeZone: "America/Bogota" })}
                </span>
                {r.staff_note && <p className="text-sm text-grafito">Respuesta: {r.staff_note}</p>}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
