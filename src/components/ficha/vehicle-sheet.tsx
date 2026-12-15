import { brand } from "@/config/brand";
import { formatCop, vehicleClasses } from "@/lib/vehicles";
import { waLink } from "@/lib/whatsapp";
import { ShareButtons } from "./share-buttons";
import {
  cityName, docTypeLabel, featureList, photoUrl, publicTitle,
  type PublicPhoto, type PublicVehicle,
} from "@/lib/public-vehicle";

const km = (n: number | null) => (n == null ? "—" : `${new Intl.NumberFormat("es-CO").format(n)} km`);

/**
 * Ficha pública móvil (H-11). Server Component; solo los botones de compartir usan JS.
 * `contact` es a quién escribe el comprador: quien compartió con su marca
 * o, si no, el vendedor. El vendedor (art. 53) se muestra siempre.
 */
export function VehicleSheet({ vehicle: v, photos, contact, pageUrl, branded = true }: {
  vehicle: PublicVehicle;
  /** false = "en blanco": sin nombre comercial arriba (el vendedor sigue abajo, art. 53). */
  branded?: boolean;
  photos: PublicPhoto[];
  contact: { name: string; phone: string; isSeller: boolean };
  pageUrl: string;
}) {
  const title = publicTitle(v);
  const features = featureList(v.features);
  const place = [v.location_zone, cityName(v.location_city_code)].filter(Boolean).join(", ");
  const message = `Hola, me interesa el ${title} de ${formatCop(v.price_cop)} que vi en ${pageUrl}`;
  const facts: [string, string][] = [
    ["Año", String(v.model_year)],
    ["Kilometraje", km(v.mileage_km)],
    ["Tipo", vehicleClasses[v.vehicle_class as keyof typeof vehicleClasses] ?? v.vehicle_class],
    ["Servicio", v.service_type === "particular" ? "Particular" : v.service_type === "publico" ? "Público" : "Oficial"],
    ["Color", v.color ?? "—"],
    ["Placa termina en", v.plate_last_char],
  ];

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-5 pb-28">
      <header className="flex items-center justify-between px-4 pt-4">
        <p className="font-titulo text-lg font-bold tracking-tight">
          {branded ? (contact.isSeller ? v.org_name : contact.name) : ""}
        </p>
        {v.status === "separado" && (
          <span className="rounded-full bg-dec-bg px-3 py-1 text-xs font-semibold text-dec-fg">Separado</span>
        )}
      </header>

      {photos.length > 0 && (
        <section aria-label="Fotos" className="flex snap-x snap-mandatory gap-2 overflow-x-auto px-4">
          {photos.map((p, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={p.file_id} src={photoUrl(p.file_id)} alt={`${title}, foto ${i + 1} de ${photos.length}`}
              className="aspect-[4/3] w-[88%] shrink-0 snap-center rounded-lg bg-borde object-cover"
              loading={i === 0 ? "eager" : "lazy"} fetchPriority={i === 0 ? "high" : "auto"} />
          ))}
        </section>
      )}

      <section className="flex flex-col gap-1 px-4">
        <h1 className="text-[26px] leading-8 font-bold">{title}</h1>
        <p className="text-[28px] leading-9 font-extrabold">{formatCop(v.price_cop)}</p>
        <p className="text-sm text-grafito">
          {[v.negotiable && "Negociable", v.accepts_tradein && "Recibe vehículo en parte de pago", v.financeable && "Financiable"]
            .filter(Boolean).join(" · ")}
        </p>
        {place && <p className="text-sm text-niebla">Ubicado en {place}</p>}
      </section>

      <section className="mx-4 rounded-lg border border-borde bg-superficie">
        <dl className="grid grid-cols-2">
          {facts.map(([k, val]) => (
            <div key={k} className="border-b border-borde p-3 odd:border-r">
              <dt className="text-xs text-niebla">{k}</dt>
              <dd className="font-semibold">{val}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Sin verificación (H-09 pendiente): nunca decir "verificado". */}
      <p className="mx-4 rounded-md bg-info-bg px-3 py-2.5 text-sm text-info-fg">
        Datos declarados por el vendedor. {brand.name} no ha verificado este vehículo ante el RUNT ni el SIMIT:
        antes de pagar, pide el certificado de tradición y revisa multas y gravámenes.
      </p>

      {v.description && (
        <section className="flex flex-col gap-2 px-4">
          <h2 className="text-lg font-semibold">Descripción</h2>
          <p className="whitespace-pre-line text-grafito">{v.description}</p>
        </section>
      )}

      {features.length > 0 && (
        <section className="flex flex-col gap-2 px-4">
          <h2 className="text-lg font-semibold">Equipamiento</h2>
          <ul className="flex flex-wrap gap-2">
            {features.map((f) => <li key={f} className="rounded-full border border-borde px-3 py-1 text-sm">{f}</li>)}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-2 px-4">
        <h2 className="text-lg font-semibold">Compartir</h2>
        <ShareButtons url={pageUrl} title={`${title} · ${formatCop(v.price_cop)}`} compact />
      </section>

      {/* Ley 1480 de 2011, arts. 50 y 53: identidad de quien vende. */}
      <section className="mx-4 flex flex-col gap-1 rounded-lg border border-borde p-4 text-sm">
        <h2 className="text-base font-semibold">Quién vende</h2>
        <p className="font-semibold">{v.seller_name}</p>
        <p>{docTypeLabel[v.seller_doc_type] ?? v.seller_doc_type} {v.seller_doc_number}</p>
        <p>{v.seller_address}, {cityName(v.seller_city_code)}</p>
        <p>Tel. {v.seller_phone} · {v.seller_email}</p>
        {!contact.isSeller && (
          <p className="mt-1 text-niebla">Te atiende {contact.name}, aliado de la red que comparte esta publicación.</p>
        )}
        <p className="mt-2 text-xs text-niebla">
          {brand.name} es una plataforma tecnológica que publica la oferta del vendedor y no es parte de la compraventa.
        </p>
      </section>

      <div className="fixed inset-x-0 bottom-0 border-t border-borde bg-superficie p-3">
        <a href={waLink(message, contact.phone)} target="_blank" rel="noopener noreferrer"
          className="mx-auto flex min-h-12 max-w-xl items-center justify-center rounded-md bg-whatsapp px-4 font-semibold text-white">
          Escribir por WhatsApp
        </a>
      </div>
    </main>
  );
}
