import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { appUrl } from "@/config/brand";
import { VehicleSheet } from "@/components/ficha/vehicle-sheet";
import { fichaMetadata } from "@/lib/ficha-metadata";
import { loadPublicVehicle, resolveShare } from "@/lib/public-vehicle";
import { OpenPing } from "./open-ping";

type Props = { params: Promise<{ code: string }> };

async function load(code: string) {
  const share = await resolveShare(code);
  if (!share) return null;
  const data = await loadPublicVehicle(share.vehicle_id);
  return data ? { share, ...data } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const data = await load(code);
  if (!data) return { title: "Publicación no disponible" };
  const site = data.share.sharer_name ?? data.vehicle.org_name;
  return fichaMetadata(data.vehicle, data.photos, `/v/${code.toUpperCase()}`, site);
}

/** Ficha compartida por WhatsApp (H-10/H-11). */
export default async function Page({ params }: Props) {
  const { code } = await params;
  const data = await load(code);
  if (!data) notFound();
  const { share, vehicle: v, photos } = data;
  const viaSharer = share.mode === "con_marca" && share.sharer_phone && share.sharer_org_id !== v.org_id;
  const contact = viaSharer
    ? { name: share.sharer_name!, phone: share.sharer_phone!, isSeller: false }
    : { name: v.org_name, phone: v.seller_phone, isSeller: true };
  return (
    <>
      <OpenPing code={code.toUpperCase()} />
      <VehicleSheet vehicle={v} photos={photos} contact={contact} branded={share.mode === "con_marca"} pageUrl={`${appUrl}/v/${code.toUpperCase()}`} />
    </>
  );
}
