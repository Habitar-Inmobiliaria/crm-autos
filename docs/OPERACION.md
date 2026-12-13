# Operación: configurar, desplegar, respaldar

Todas las cuentas se crean con el correo y el medio de pago **de la empresa**,
no de una persona (ver requerimientos, "Protección legal al contratar el desarrollo").

## 1. Supabase

1. Crear proyecto. **Región:** São Paulo (`sa-east-1`), la más cercana.
   Esto es transferencia internacional de datos (Ley 1581): documentarla en la
   política de tratamiento y firmar el DPA de Supabase antes de cargar datos reales.
2. Aplicar migraciones: `supabase link` y `supabase db push`, o pegar en orden
   los archivos de `supabase/migrations/` en el editor SQL. Luego `supabase/seed.sql`
   **solo en desarrollo** (sus textos legales son borradores).
   En producción, el panel queda bloqueado (`/legal/no-disponible`) hasta cargar los
   textos legales definitivos: la puerta legal falla cerrada. Los documentos legales
   no se editan ni se borran; un cambio es una versión nueva.
3. **Settings → API → Exposed schemas:** agregar `app`. Quitar `public` si no se usa.
4. **Auth → Providers → Email:** activar; "Confirm email" activo.
   Supabase solo deja editar plantillas con SMTP propio (paso 7). Sin SMTP, el correo
   por defecto trae un enlace (`?code=…`) que `/auth/confirmar` también acepta; sirve
   para pruebas (unos 2 correos/hora y solo a miembros del equipo de Supabase).
   Con SMTP: plantilla "Magic Link" con `{{ .Token }}` (código de 6 dígitos) y el enlace
   `{{ .SiteURL }}/auth/confirmar?token_hash={{ .TokenHash }}&type=email`.
   **Auth → URL configuration → Redirect URLs:** agregar `https://<host>/auth/confirmar**`.
5. **Auth → MFA:** TOTP activado.
6. **Auth → Bot and Abuse Protection:** Turnstile con la llave secreta de Cloudflare.
7. **Auth → SMTP:** configurar Resend (el SMTP de Supabase no sirve para producción).
8. **Auth → URL configuration:** Site URL = `https://app.<dominio>`.
9. Staff de la plataforma: `update app.users set is_platform_staff = true where email = '…';`
   (solo desde el editor SQL, con MFA activo en la cuenta de Supabase).

## 2. Cloudflare

1. Dominio en Cloudflare (DNS con proxy). Free plan al inicio.
2. Worker: `pnpm deploy` (requiere `wrangler login`). Ruta `app.<dominio>/*`.
3. Variables públicas en `wrangler.jsonc` → `vars` y secretos con
   `wrangler secret put SUPABASE_SERVICE_ROLE_KEY` (y `RESEND_API_KEY`).
4. Turnstile: crear widget para `app.<dominio>`; site key en `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.
5. Plan Free trae una regla de rate limiting: usarla en `/ingresar` y `/auth/*`.

## 3. Respaldo y restauración (RNF-05)

El workflow `respaldo.yml` vuelca `app` y `auth` cada noche, cifra con GPG y sube a R2.

Restaurar en un proyecto de prueba:

```bash
aws s3 cp s3://$R2_BUCKET/respaldos/db-AAAAMMDD….dump.gpg . --endpoint-url https://$R2_ACCOUNT_ID.r2.cloudflarestorage.com
gpg --decrypt db-….dump.gpg > db.dump
pg_restore --no-owner --clean --if-exists -d "$URL_PROYECTO_DE_PRUEBA" db.dump
```

Probar la restauración **una vez antes del lanzamiento y luego cada trimestre**,
y anotar fecha y resultado. Un respaldo que nunca se restauró no es un respaldo.

## 4. Catálogo de versiones

`scripts/importar-catalogo.mjs` carga un CSV (marca, línea, versión, años, código…) en
`app.catalog_versions`. Es idempotente: el código identifica la versión, así que una guía
nueva actualiza sin duplicar.

```bash
node scripts/importar-catalogo.mjs guia.csv fasecolda 2026-12 | psql "$SUPABASE_DB_URL"
```

**Solo con una fuente que tengamos derecho a usar comercialmente.** La guía de Fasecolda
es de consulta pública gratuita en su web, pero eso no autoriza descargarla o copiarla en
bloque para un producto; el acceso por sistema es un servicio para aseguradoras. Antes de
importar, pedir autorización escrita a Fasecolda. No usar copias de terceros (Scribd, foros).

## 5. Checklist antes de abrir a aliados reales

- [ ] CI verde: pruebas de aislamiento con cada rol
- [ ] Ninguna llave de servicio en el frontend ni en el repo
- [ ] MFA para owners, admins y staff
- [ ] Textos legales revisados por abogado y cargados con versión nueva (no `borrador`)
- [ ] DPA de Supabase, Cloudflare y Resend firmados; región declarada en la política
- [ ] Supabase en plan Pro, o respaldo propio verificado con una restauración real
- [ ] Festivos 2027 en `app.holidays_co`
- [ ] Marca definitiva registrada o al menos con búsqueda de antecedentes en la SIC
