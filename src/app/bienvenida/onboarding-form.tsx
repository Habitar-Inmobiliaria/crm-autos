"use client";
import { useActionState, useState } from "react";
import { brand } from "@/config/brand";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import { orgKinds, slugify } from "@/lib/validation";
import { createOrganization, type OnboardingState } from "./actions";

export function OnboardingForm() {
  const [state, action, pending] = useActionState<OnboardingState, FormData>(createOrganization, {});
  const [displayName, setDisplayName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const e = state.errors ?? {};

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Field label="Tu nombre completo" error={e.fullName}>
        <input name="fullName" className={inputClass} autoComplete="name" required aria-invalid={!!e.fullName} />
      </Field>
      <Field label="Tu celular" hint="Lo usamos para soporte por WhatsApp." error={e.phone}>
        <input name="phone" className={inputClass} type="tel" inputMode="tel" autoComplete="tel" placeholder="300 123 4567" required aria-invalid={!!e.phone} />
      </Field>
      <Field label="¿Qué tipo de negocio tienes?" error={e.kind}>
        <select name="kind" className={inputClass} defaultValue="compraventa">
          {Object.entries(orgKinds).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </Field>
      <Field label="Nombre de tu negocio" error={e.displayName}>
        <input name="displayName" className={inputClass} required value={displayName} aria-invalid={!!e.displayName}
          onChange={(ev) => { setDisplayName(ev.target.value); if (!slugTouched) setSlug(slugify(ev.target.value)); }} />
      </Field>
      <Field label="Dirección de tu página" hint={`${slug || "tu-negocio"}.${brand.rootDomain}`} error={e.slug}>
        <input name="slug" className={inputClass} required value={slug} aria-invalid={!!e.slug} autoCapitalize="none"
          onChange={(ev) => { setSlugTouched(true); setSlug(ev.target.value.toLowerCase()); }} />
      </Field>
      {e.form && <Alert tone="error">{e.form}</Alert>}
      <Button disabled={pending}>{pending ? "Creando…" : "Crear mi negocio"}</Button>
    </form>
  );
}
