import type { Metadata } from "next";
import { Button, Card, inputClass } from "@/components/ui";
import { requireStaff } from "@/lib/staff";
import { cityName, docTypeLabel } from "@/lib/public-vehicle";
import { reviewIdentity, reviewNetwork, suspendOrg, updateSuggestion } from "./actions";
import { suggestionCategories, suggestionStatus } from "@/lib/suggestions";
import { networkStatusLabels } from "@/lib/allies";

export const metadata: Metadata = { title: "Revisión (staff)" };

type Row = {
  org_id: string; legal_name: string; doc_type: string; doc_number: string; address: string; city_code: string;
  phone: string; email: string; rut_file_id: string | null; chamber_cert_file_id: string | null;
  chamber_cert_date: string | null; id_doc_file_id: string | null; submitted_at: string | null; verified_at: string | null;
  organizations: { display_name: string; slug: string; kind: string; kyc_status: string };
};

const doc = (id: string | null, label: string) =>
  id ? <a className="text-enlace underline" href={`/api/archivos/${id}`} target="_blank" rel="noopener">{label}</a>
     : <span className="text-dec-fg">{label}: falta</span>;

/** Backoffice mínimo (H-25): revisar identidades y suspender organizaciones. */
export default async function Page() {
  const { supabase } = await requireStaff();
  const { data } = await supabase.from("org_identity")
    .select("*, organizations!inner(display_name, slug, kind, kyc_status)")
    .order("submitted_at", { ascending: true });
  const rows = (data ?? []) as Row[];
  const queue = rows.filter((r) => r.submitted_at && !r.verified_at);
  const { data: net } = await supabase.rpc("staff_network_queue");
  const network = (net ?? []) as { org_id: string; display_name: string; kind: string; kyc_status: string; status: string; requested_at: string | null; invited_by: string | null }[];
  const netPending = network.filter((n) => n.status === "pendiente");
  const { data: sug } = await supabase.from("feature_suggestions")
    .select("id, category, title, body, status, staff_note, created_at, organizations(display_name)")
    .order("created_at", { ascending: false }).limit(100);
  const suggestions = (sug ?? []) as unknown as {
    id: string; category: keyof typeof suggestionCategories; title: string; body: string;
    status: keyof typeof suggestionStatus; staff_note: string | null; created_at: string; organizations: { display_name: string } | null;
  }[];
  const verified = rows.filter((r) => r.verified_at);

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-6">
      <h1 className="text-[28px] leading-9 font-bold">Revisión de staff</h1>
      <p className="text-sm"><a className="text-enlace underline" href="/staff/facturacion">Facturación: planes, cobros y pagos →</a></p>
      <p className="text-sm text-grafito">
        Antes de aprobar: compara la razón social y el NIT con el RUT y la cámara de comercio (menos de 90 días),
        confirma que el representante coincide con el documento y que la dirección existe. Toda decisión queda en auditoría.
      </p>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Pendientes ({queue.length})</h2>
        {queue.length === 0 && <p className="text-niebla">No hay identidades en revisión.</p>}
        {queue.map((r) => (
          <Card key={r.org_id}>
            <p className="text-lg font-semibold">{r.organizations.display_name} <span className="text-sm text-niebla">({r.organizations.kind})</span></p>
            <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
              <div><dt className="text-niebla">Razón social</dt><dd>{r.legal_name}</dd></div>
              <div><dt className="text-niebla">Documento</dt><dd>{docTypeLabel[r.doc_type] ?? r.doc_type} {r.doc_number}</dd></div>
              <div><dt className="text-niebla">Dirección</dt><dd>{r.address}, {cityName(r.city_code)}</dd></div>
              <div><dt className="text-niebla">Contacto</dt><dd>{r.phone} · {r.email}</dd></div>
              <div><dt className="text-niebla">Cámara de comercio</dt><dd>{r.chamber_cert_date ?? "—"}</dd></div>
              <div><dt className="text-niebla">Enviada</dt><dd>{r.submitted_at?.slice(0, 16).replace("T", " ")}</dd></div>
            </dl>
            <p className="mt-2 flex flex-wrap gap-4 text-sm">
              {doc(r.rut_file_id, "RUT")} {doc(r.id_doc_file_id, "Documento")} {doc(r.chamber_cert_file_id, "Cámara de comercio")}
            </p>
            <form action={reviewIdentity} className="mt-4 flex flex-col gap-2">
              <input type="hidden" name="org" value={r.org_id} />
              <label className="text-sm font-semibold" htmlFor={`n-${r.org_id}`}>Nota para el aliado (obligatoria si rechazas)</label>
              <textarea id={`n-${r.org_id}`} name="note" rows={2} className={`${inputClass} py-2`} />
              <div className="flex gap-2">
                <Button name="decision" value="aprobar">Aprobar</Button>
                <Button name="decision" value="rechazar" variant="secondary">Rechazar con nota</Button>
              </div>
            </form>
          </Card>
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Solicitudes para entrar a la red ({netPending.length})</h2>
        <p className="text-sm text-grafito">Solo se aprueba con la identidad comercial verificada. Rechazar exige un motivo que verá el aliado.</p>
        {netPending.length === 0 && <p className="text-niebla">No hay solicitudes.</p>}
        {netPending.map((n) => (
          <Card key={n.org_id}>
            <p className="text-lg font-semibold">{n.display_name} <span className="text-sm text-niebla">({n.kind})</span></p>
            <p className="text-sm text-grafito">
              Identidad: <strong>{n.kyc_status}</strong> · Pidió el {n.requested_at?.slice(0, 10) ?? "—"}
              {n.invited_by && <> · Invitado por {n.invited_by}</>}
            </p>
            <form action={reviewNetwork} className="mt-3 flex flex-col gap-2">
              <input type="hidden" name="org" value={n.org_id} />
              <label className="text-sm font-semibold" htmlFor={`r-${n.org_id}`}>Motivo (obligatorio si rechazas)</label>
              <textarea id={`r-${n.org_id}`} name="note" rows={2} className={`${inputClass} py-2`} />
              <div className="flex gap-2">
                <Button name="decision" value="aprobar" disabled={n.kyc_status !== "verificado"}>Aprobar ingreso</Button>
                <Button name="decision" value="rechazar" variant="secondary">Rechazar con motivo</Button>
              </div>
            </form>
          </Card>
        ))}
        {network.length > netPending.length && (
          <p className="text-sm text-niebla">
            En la red: {network.filter((n) => n.status !== "pendiente").map((n) => `${n.display_name} (${networkStatusLabels[n.status] ?? n.status})`).join(", ")}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Sugerencias ({suggestions.filter((x) => x.status === "recibida").length} nuevas)</h2>
        {suggestions.length === 0 && <p className="text-niebla">Aún no hay sugerencias.</p>}
        {suggestions.map((x) => (
          <details key={x.id} className="rounded-lg border border-borde bg-superficie p-4" open={x.status === "recibida"}>
            <summary className="cursor-pointer">
              <strong>{x.title}</strong>{" "}
              <span className="text-sm text-niebla">· {x.organizations?.display_name} · {suggestionCategories[x.category]} · {suggestionStatus[x.status]}</span>
            </summary>
            <p className="mt-2 whitespace-pre-line text-sm text-grafito">{x.body}</p>
            <form action={updateSuggestion} className="mt-3 flex flex-col gap-2">
              <input type="hidden" name="id" value={x.id} />
              <select name="status" defaultValue={x.status} className={inputClass} aria-label="Estado">
                {Object.entries(suggestionStatus).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <textarea name="note" rows={2} defaultValue={x.staff_note ?? ""} maxLength={1000}
                aria-label="Respuesta para el aliado" placeholder="Respuesta que verá el aliado (opcional)" className={`${inputClass} py-2`} />
              <div><Button variant="secondary">Guardar</Button></div>
            </form>
          </details>
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Verificadas ({verified.length})</h2>
        {verified.map((r) => (
          <details key={r.org_id} className="rounded-lg border border-borde bg-superficie p-4">
            <summary className="cursor-pointer font-semibold">{r.organizations.display_name} · {r.legal_name}</summary>
            <form action={suspendOrg} className="mt-3 flex flex-col gap-2">
              <input type="hidden" name="org" value={r.org_id} />
              <label className="text-sm" htmlFor={`s-${r.org_id}`}>Motivo de la suspensión (lo verá el aliado)</label>
              <textarea id={`s-${r.org_id}`} name="note" rows={2} required minLength={10} className={`${inputClass} py-2`} />
              <Button variant="secondary">Suspender y retirar publicaciones</Button>
            </form>
          </details>
        ))}
      </section>
    </main>
  );
}
