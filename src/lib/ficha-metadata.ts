import "server-only";
import type { Metadata } from "next";
import { formatCop } from "@/lib/vehicles";
import { cityName, photoUrl, publicTitle, type PublicPhoto, type PublicVehicle } from "@/lib/public-vehicle";

/** Vista previa de WhatsApp: título, precio y foto principal (H-10). */
export function fichaMetadata(v: PublicVehicle, photos: PublicPhoto[], path: string, siteName: string): Metadata {
  const title = `${publicTitle(v)} · ${formatCop(v.price_cop)}`;
  const description = [v.mileage_km != null && `${new Intl.NumberFormat("es-CO").format(v.mileage_km)} km`,
    cityName(v.location_city_code), v.status === "separado" && "Separado"].filter(Boolean).join(" · ");
  const image = photos[0] ? photoUrl(photos[0].file_id) : undefined;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website", url: path, title, description, siteName, locale: "es_CO",
      images: image ? [{ url: image, width: 1600, height: 1200, alt: publicTitle(v) }] : undefined,
    },
  };
}
