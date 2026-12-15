import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui";
import { requirePanelAccess } from "@/lib/gate";
import { NewContactForm } from "../contact-forms";

export const metadata: Metadata = { title: "Nuevo contacto" };

export default async function Page() {
  await requirePanelAccess();
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Link href="/panel/contactos" className="text-sm text-enlace underline">← Contactos</Link>
      <h1 className="text-[28px] leading-9 font-bold">Nuevo contacto</h1>
      <Card><NewContactForm /></Card>
    </div>
  );
}
