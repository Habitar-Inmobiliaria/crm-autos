import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { brand } from "@/config/brand";

const kinds = ["terminos_saas", "politica_datos", "aviso_privacidad", "contrato_transmision", "contrato_red_aliados"] as const;

export const metadata: Metadata = { title: "Documento legal" };

// Texto vigente, público: la política de datos debe poder leerse antes de registrarse.
export default async function Page({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (!kinds.includes(kind as (typeof kinds)[number])) notFound();
  const supabase = await createClient();
  const { data: current } = await supabase.from("current_legal_documents").select("id, version").eq("kind", kind).maybeSingle();
  if (!current) notFound();
  const { data: doc } = await supabase.from("legal_documents").select("body_markdown, effective_from").eq("id", current.id).single();
  if (!doc) notFound();
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10">
      <p className="mb-6 font-titulo text-xl font-bold">{brand.name}<span className="text-senal">.</span></p>
      <p className="mb-4 text-xs text-niebla">
        Versión {current.version} · vigente desde {new Date(doc.effective_from).toLocaleDateString("es-CO")} · {brand.legalEntity}
      </p>
      <article className="text-sm whitespace-pre-wrap text-grafito">{doc.body_markdown}</article>
    </main>
  );
}
