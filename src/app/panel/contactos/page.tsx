import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink, Card, inputClass } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";
import { sourceLabels, type Source } from "@/lib/leads";

export const metadata: Metadata = { title: "Contactos" };

type Row = {
  id: string; full_name: string | null; phone_e164: string | null; email: string | null; source: string;
  open_leads: number; total_leads: number; last_interaction_at: string; has_consent: boolean; can_market: boolean;
};
type Props = { searchParams: Promise<{ q?: string; filtro?: string }> };

export default async function Page({ searchParams }: Props) {
  const { q = "", filtro } = await searchParams;
  const { supabase, active } = await requirePanelAccess();
  let query = supabase.from("contact_directory").select("*").eq("org_id", active.org_id)
    .order("last_interaction_at", { ascending: false }).limit(200);
  const term = q.trim().replace(/[%,()*]/g, "").slice(0, 60);
  if (term) {
    const digits = term.replace(/\D/g, "");
    query = query.or(digits.length >= 4 ? `phone_e164.ilike.*${digits}*` : `full_name.ilike.*${term}*,email.ilike.*${term}*`);
  }
  if (filtro === "sin_autorizacion") query = query.eq("has_consent", false);
  if (filtro === "ofertas") query = query.eq("can_market", true);
  const { data, error } = await query;
  if (error) throw error;
  const rows = (data ?? []) as Row[];
  const readOnly = active.role === "solo_lectura";
  const filters = [["", "Todos"], ["sin_autorizacion", "Sin autorización"], ["ofertas", "Aceptan ofertas"]] as const;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] leading-9 font-bold">Contactos <span className="text-niebla">({rows.length})</span></h1>
        {!readOnly && <ButtonLink href="/panel/contactos/nuevo">Nuevo contacto</ButtonLink>}
      </div>
      <form className="flex gap-2" role="search">
        <label htmlFor="q" className="sr-only">Buscar por nombre, celular o correo</label>
        <input id="q" name="q" defaultValue={q} placeholder="Nombre, celular o correo" className={inputClass} />
        {filtro && <input type="hidden" name="filtro" value={filtro} />}
        <button className="min-h-11 rounded-md bg-asfalto px-4 font-semibold text-white">Buscar</button>
      </form>
      <nav className="flex flex-wrap gap-2 text-sm" aria-label="Filtros">
        {filters.map(([k, l]) => (
          <Link key={k} href={`/panel/contactos?${new URLSearchParams({ ...(q ? { q } : {}), ...(k ? { filtro: k } : {}) })}`}
            aria-current={(filtro ?? "") === k ? "page" : undefined}
            className={`rounded-full border px-3 py-1.5 ${(filtro ?? "") === k ? "border-asfalto bg-asfalto text-white" : "border-borde"}`}>{l}</Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <Card><p className="text-grafito">{term || filtro ? "Ningún contacto coincide." : "Aquí aparecerán las personas que registres como leads o contactos."}</p></Card>
      ) : (
        <ul className="divide-y divide-borde rounded-lg border border-borde bg-superficie">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/panel/contactos/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 p-3 hover:bg-fondo">
                <span className="flex flex-col">
                  <span className="font-semibold">{r.full_name || r.phone_e164}</span>
                  <span className="text-sm text-grafito">
                    {r.phone_e164} · {sourceLabels[r.source as Source] ?? r.source} · {r.open_leads} lead{r.open_leads === 1 ? "" : "s"} abierto{r.open_leads === 1 ? "" : "s"}
                  </span>
                </span>
                <span className="flex flex-col items-end gap-1 text-xs">
                  <span className="text-niebla">Última vez {new Date(r.last_interaction_at).toLocaleDateString("es-CO")}</span>
                  {r.can_market ? <span className="rounded-full bg-ok-bg px-2 py-0.5 font-semibold text-ok-fg">Acepta ofertas</span>
                    : r.has_consent ? <span className="rounded-full bg-info-bg px-2 py-0.5 text-info-fg">Autorizó atención</span>
                    : <span className="rounded-full bg-dec-bg px-2 py-0.5 text-dec-fg">Sin autorización</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
