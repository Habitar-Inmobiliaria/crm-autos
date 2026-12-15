"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { waLink } from "@/lib/whatsapp";
import { openRequest } from "../actions";

/** El contacto del aliado se muestra al abrir; abrir queda registrado y el aliado lo ve. */
export function OpenRequest({ requestId, opened, phone, message }: {
  requestId: string; opened: boolean; phone: string | null; message: string;
}) {
  const [isOpen, setOpen] = useState(opened);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (isOpen) {
    return phone ? (
      <a href={waLink(message, phone)} target="_blank" rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center justify-center rounded-md bg-whatsapp px-4 font-semibold text-white">
        Ofrecer por WhatsApp
      </a>
    ) : <p className="text-sm text-niebla">El aliado no tiene teléfono registrado.</p>;
  }
  return (
    <div className="flex flex-col gap-1">
      <Button type="button" disabled={pending}
        onClick={() => start(async () => { const r = await openRequest(requestId); if (r.error) setError(r.error); else setOpen(true); })}>
        {pending ? "Abriendo…" : "Ver contacto del aliado"}
      </Button>
      <p className="text-xs text-niebla">El aliado sabrá que abriste su pedido. Si cierras el negocio, regístralo como co-venta.</p>
      {error && <p role="alert" className="text-sm text-err-fg">{error}</p>}
    </div>
  );
}
