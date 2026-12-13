"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import { Turnstile } from "@/components/turnstile";

const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "";

type Step = "email" | "code" | "password";

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const supabase = createClient();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const needsCaptcha = Boolean(siteKey) && !captcha;

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: {
        shouldCreateUser: true,
        captchaToken: captcha ?? undefined,
        emailRedirectTo: `${window.location.origin}/auth/confirmar?next=${encodeURIComponent(next)}`,
      },
    });
    setBusy(false);
    if (error) return setError(friendly(error.message));
    setStep("code");
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: "email" });
    setBusy(false);
    if (error) return setError("El código no es válido o ya venció. Pide uno nuevo.");
    router.replace(next);
    router.refresh();
  }

  async function withPassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
      options: { captchaToken: captcha ?? undefined },
    });
    setBusy(false);
    if (error) return setError("Correo o contraseña incorrectos.");
    router.replace(next);
    router.refresh();
  }

  if (step === "code") {
    return (
      <form onSubmit={verifyCode} className="flex flex-col gap-4">
        <Alert>Enviamos un código de 6 dígitos a <strong>{email}</strong>. Revisa también la carpeta de spam.</Alert>
        <Field label="Código">
          <input className={`${inputClass} tracking-[0.3em]`} inputMode="numeric" autoComplete="one-time-code"
            pattern="[0-9]{6,8}" maxLength={8} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
        </Field>
        {error && <Alert tone="error">{error}</Alert>}
        <Button disabled={busy}>{busy ? "Verificando…" : "Entrar"}</Button>
        <button type="button" className="text-sm text-enlace" onClick={() => { setStep("email"); setCode(""); }}>
          Usar otro correo
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={step === "password" ? withPassword : sendCode} className="flex flex-col gap-4">
      <Field label="Correo">
        <input className={inputClass} type="email" autoComplete="email" required autoFocus
          value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      {step === "password" && (
        <Field label="Contraseña">
          <input className={inputClass} type="password" autoComplete="current-password" required minLength={10}
            value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
      )}
      <Turnstile siteKey={siteKey} onToken={setCaptcha} />
      {error && <Alert tone="error">{error}</Alert>}
      <Button disabled={busy || needsCaptcha}>
        {busy ? "Un momento…" : step === "password" ? "Entrar" : "Enviarme un código"}
      </Button>
      <button type="button" className="text-sm text-enlace"
        onClick={() => { setStep(step === "password" ? "email" : "password"); setError(null); }}>
        {step === "password" ? "Prefiero recibir un código" : "Entrar con contraseña"}
      </button>
      <p className="text-xs text-niebla">
        Al continuar aceptas que tratemos tu correo para darte acceso, según la{" "}
        <Link className="text-enlace underline" href="/legal/politica_datos">política de tratamiento de datos</Link>.
      </p>
    </form>
  );
}

function friendly(msg: string) {
  if (/rate limit|seconds/i.test(msg)) return "Pediste muchos códigos seguidos. Espera un minuto e intenta de nuevo.";
  if (/captcha/i.test(msg)) return "No pudimos verificar que no eres un robot. Recarga la página.";
  return "No pudimos enviar el código. Intenta de nuevo.";
}
