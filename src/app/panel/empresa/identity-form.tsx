"use client";
import { useActionState } from "react";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import { saveIdentity, type IdentityState } from "./actions";

export type IdentityDefaults = {
  legal_name?: string; doc_type?: string; doc_number?: string; address?: string; city_code?: string;
  phone?: string; email?: string; chamber_cert_date?: string | null;
};

export function IdentityForm({ defaults, disabled }: { defaults: IdentityDefaults; disabled: boolean }) {
  const [state, action, pending] = useActionState<IdentityState, FormData>(saveIdentity, {});
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <fieldset disabled={disabled || pending} className="contents">
        <div className="sm:col-span-2">
          <Field label="Nombre o razón social" hint="Tal como aparece en el RUT">
            <input name="legalName" required defaultValue={defaults.legal_name} className={inputClass} />
          </Field>
        </div>
        <Field label="Tipo de documento">
          <select name="docType" defaultValue={defaults.doc_type ?? "NIT"} className={inputClass}>
            <option value="NIT">NIT (empresa o comerciante)</option>
            <option value="CC">Cédula de ciudadanía</option>
            <option value="CE">Cédula de extranjería</option>
            <option value="PPT">PPT</option>
            <option value="PAS">Pasaporte</option>
          </select>
        </Field>
        <Field label="Número" hint="NIT con dígito de verificación, ej. 900123456-7">
          <input name="docNumber" required defaultValue={defaults.doc_number} inputMode="numeric" className={inputClass} />
        </Field>
        <Field label="Dirección del establecimiento">
          <input name="address" required defaultValue={defaults.address} className={inputClass} />
        </Field>
        <Field label="Municipio">
          <select name="cityCode" defaultValue={defaults.city_code ?? "63001"} className={inputClass}>
            <option value="63001">Armenia</option>
            <option value="63130">Calarcá</option>
            <option value="63470">Montenegro</option>
            <option value="63190">Circasia</option>
          </select>
        </Field>
        <Field label="Teléfono de atención" hint="Celular o fijo; se muestra a los compradores">
          <input name="phone" required defaultValue={defaults.phone} inputMode="tel" className={inputClass} />
        </Field>
        <Field label="Correo de atención" hint="Se muestra a los compradores">
          <input name="email" type="email" required defaultValue={defaults.email} className={inputClass} />
        </Field>
        <Field label="Fecha del certificado de cámara de comercio" hint="Debe tener menos de 90 días. Solo si tienes NIT">
          <input name="chamberCertDate" type="date" defaultValue={defaults.chamber_cert_date ?? ""} className={inputClass} />
        </Field>
        <div className="flex items-end sm:col-span-2">
          <Button>{pending ? "Guardando…" : "Guardar datos"}</Button>
        </div>
      </fieldset>
      {state.error && <div className="sm:col-span-2"><Alert tone="error">{state.error}</Alert></div>}
      {state.ok && <div className="sm:col-span-2"><Alert tone="ok">Datos guardados.</Alert></div>}
    </form>
  );
}
