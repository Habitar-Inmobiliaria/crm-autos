"use client";
import { useState, useTransition } from "react";
import { Alert, Button } from "@/components/ui";
import { submitIdentity } from "./actions";

export function SubmitIdentity() {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      <Button type="button" disabled={pending} onClick={() => start(async () => {
        const r = await submitIdentity(); setError(r.error ?? null);
      })}>{pending ? "Enviando…" : "Enviar a revisión"}</Button>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
