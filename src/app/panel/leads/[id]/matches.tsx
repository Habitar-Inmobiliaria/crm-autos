"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import { publishRequest } from "../actions";

export function PublishRequestButton({ leadId, published }: { leadId: string; published: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (published) return null;
  return (
    <div className="flex flex-col gap-1">
      <Button type="button" variant="secondary" disabled={pending}
        onClick={() => start(async () => { const r = await publishRequest(leadId); setError(r.error ?? null); })}>
        {pending ? "Publicando…" : "Pedir a la red"}
      </Button>
      <p className="text-xs text-niebla">Los aliados ven solo los criterios, nunca el nombre ni el teléfono del cliente. Vence en 30 días.</p>
      {error && <p role="alert" className="text-sm text-err-fg">{error}</p>}
    </div>
  );
}
