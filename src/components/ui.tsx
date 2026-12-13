import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { brand } from "@/config/brand";

const base =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-[15px] font-semibold transition-colors duration-[var(--g-dur-rapida)] disabled:opacity-60";
const variants = {
  primary: "bg-asfalto text-white hover:bg-grafito",
  secondary: "border border-borde-fuerte bg-superficie text-asfalto hover:bg-fondo",
  whatsapp: "bg-whatsapp text-white hover:opacity-90",
  ghost: "text-enlace underline-offset-2 hover:underline",
};
type Variant = keyof typeof variants;

export function Button({ variant = "primary", className = "", ...props }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button className={`${base} ${variants[variant]} ${className}`} {...props} />;
}

export function ButtonLink({ variant = "primary", className = "", ...props }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link className={`${base} ${variants[variant]} ${className}`} {...props} />;
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold text-asfalto">{label}</span>
      {children}
      {hint && !error && <span className="text-xs text-niebla">{hint}</span>}
      {error && <span className="text-xs font-medium text-err-fg">{error}</span>}
    </label>
  );
}

export const inputClass =
  "min-h-11 w-full rounded-md border border-borde-fuerte bg-superficie px-3 text-base text-asfalto placeholder:text-niebla aria-[invalid=true]:border-err-borde";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-lg border border-borde bg-superficie p-5 sm:p-6 ${className}`}>{children}</section>;
}

export function Alert({ tone = "info", children }: { tone?: "info" | "error" | "ok" | "aviso"; children: ReactNode }) {
  const tones = {
    info: "bg-info-bg text-info-fg",
    error: "bg-err-bg text-err-fg",
    ok: "bg-ok-bg text-ok-fg",
    aviso: "bg-dec-bg text-dec-fg",
  };
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-md px-3 py-2.5 text-sm ${tones[tone]}`}>
      {children}
    </div>
  );
}

/** Pantallas de acceso: centradas, una columna, pensadas para 375 px. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-10">
      <p className="font-titulo text-xl font-bold tracking-tight">
        {brand.name}<span className="text-senal">.</span>
      </p>
      <div className="flex flex-col gap-1">
        <h1 className="text-[28px] leading-9 font-bold">{title}</h1>
        {subtitle && <p className="text-grafito">{subtitle}</p>}
      </div>
      {children}
    </main>
  );
}
