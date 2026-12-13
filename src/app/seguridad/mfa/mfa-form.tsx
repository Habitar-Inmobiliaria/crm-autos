"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Alert, Button, Field, inputClass } from "@/components/ui";

export function MfaForm({ factorId: existing, next = "/panel" }: { factorId: string | null; next?: "/panel" | "/staff" }) {
  const router = useRouter();
  const supabase = createClient();
  const [factorId, setFactorId] = useState<string | null>(existing);
  const [qr, setQr] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (existing) return;
    (async () => {
      // Limpia intentos previos sin verificar para no acumular factores.
      const { data: list } = await supabase.auth.mfa.listFactors();
      for (const f of list?.all ?? []) {
        if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `app-${Date.now()}` });
      if (error) return setError("No pudimos iniciar la activación. Recarga la página.");
      setFactorId(data.id);
      setQr(data.totp.qr_code);
      setSecret(data.totp.secret);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing]);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true); setError(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setBusy(false);
    if (error) return setError("Código incorrecto. Revisa que la hora de tu celular esté en automático.");
    router.replace(next);
    router.refresh();
  }

  return (
    <form onSubmit={verify} className="flex flex-col gap-4">
      {!existing && (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-borde bg-superficie p-4">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="Código QR para tu app de autenticación" width={180} height={180} />
          ) : (
            <div className="h-[180px] w-[180px] animate-pulse rounded-md bg-neutro-bg" aria-hidden />
          )}
          {secret && (
            <p className="text-center text-xs text-niebla">
              ¿No puedes escanear? Escribe esta clave: <code className="break-all text-grafito">{secret}</code>
            </p>
          )}
        </div>
      )}
      <Field label="Código de 6 dígitos">
        <input className={`${inputClass} tracking-[0.3em]`} inputMode="numeric" autoComplete="one-time-code"
          pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)} />
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      <Button disabled={busy || !factorId}>{busy ? "Verificando…" : existing ? "Continuar" : "Activar y continuar"}</Button>
    </form>
  );
}
