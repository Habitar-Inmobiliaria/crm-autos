import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { appUrl } from "@/config/brand";
import { VehicleSheet } from "@/components/ficha/vehicle-sheet";
import { fichaMetadata } from "@/lib/ficha-metadata";
import { loadPublicVehicle } from "@/lib/public-vehicle";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await loadPublicVehicle((await params).id);
  if (!data) return { title: "Vehículo no disponible" };
  return fichaMetadata(data.vehicle, data.photos, `/vehiculo/${data.vehicle.id}`, data.vehicle.org_name);
}

/** Ficha pública directa (la usa la web del aliado). */
export default async function Page({ params }: Props) {
  const data = await loadPublicVehicle((await params).id);
  if (!data) notFound();
  const { vehicle: v, photos } = data;
  return (
    <VehicleSheet vehicle={v} photos={photos} pageUrl={`${appUrl}/vehiculo/${v.id}`}
      contact={{ name: v.org_name, phone: v.seller_phone, isSeller: true }} />
  );
}
