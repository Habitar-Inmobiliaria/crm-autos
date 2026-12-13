# CRM de vehículos usados · MVP

Inventario, ficha para WhatsApp, red de aliados con co-venta y leads con
cumplimiento legal, para compraventas y comisionistas de usados (arranque:
Armenia, Quindío).

> **Marca:** el nombre comercial es provisional y vive solo en
> `src/config/brand.ts` (variable `NEXT_PUBLIC_BRAND_NAME`). `pnpm check:brand`
> falla si aparece escrito en otro archivo.

## Stack (escenario austero, ~USD 0/mes)

| Capa | Elección | Plan | Nota |
|---|---|---|---|
| Web y panel | Next.js 16 en Cloudflare Workers (OpenNext) | Workers Free | Vercel Hobby prohíbe uso comercial |
| Datos y auth | Supabase (Postgres 16, Auth, RLS) | Free | Sin respaldos y se pausa a los 7 días sin uso: ver abajo |
| Archivos | Cloudflare R2 | Free (10 GB) | Sprint 2 |
| Anti-bots | Cloudflare Turnstile | Gratis | Integrado con Supabase Auth |
| Backoffice | Cloudflare Access | Free (≤50 usuarios) | Sprint 3 |
| Correo | Resend | Free (3.000/mes) | Opcional; sin él, invitaciones por enlace/WhatsApp |
| Respaldo | GitHub Actions → R2 cifrado | Gratis | `.github/workflows/respaldo.yml` |

**Antes de cargar datos reales de aliados**, pasar Supabase a Pro (USD 25/mes):
respaldos diarios gestionados y sin pausas. El respaldo propio sigue como segunda copia.

## Seguridad: dónde vive cada regla

La seguridad está en la base, no en la interfaz. La app solo enruta.

- **Aislamiento entre organizaciones:** RLS en *todas* las tablas del esquema
  `app`, denegar por defecto (`supabase/migrations/…02_endurecer_rls_y_red.sql`).
- **Red sin placa ni VIN:** los aliados leen la red solo por la vista
  `app.network_vehicles`, que no tiene placa, VIN, motor ni mandato. La política
  `veh_network` del esquema v0.1, que dejaba ver esas columnas, se eliminó.
- **MFA:** un owner/admin sin sesión `aal2` no ve su organización (lo exige la base).
- **Evidencia legal:** las aceptaciones se registran solo desde el servidor
  (`service_role`) con la IP de `CF-Connecting-IP`; son de solo inserción.
- **Invitaciones:** token de 256 bits, se guarda solo su hash, un uso, 72 h,
  ligado al correo invitado.

Todo esto se prueba en `supabase/tests/` en cada PR. **Si una prueba de
aislamiento falla, no se despliega.**

## Desarrollo local

```bash
pnpm install
cp .env.example .env.local   # completar con un proyecto Supabase de desarrollo
pnpm dev
```

Pruebas de base (Postgres 16 local, sin Supabase):

```bash
PGHOST=localhost PGUSER=postgres pnpm test:db
```

Otras: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm check:brand`.

## Despliegue

Ver [docs/OPERACION.md](docs/OPERACION.md): configuración de Supabase,
Cloudflare, secretos, respaldo y restauración.

## Estado por sprint

| Sprint | Historias | Estado |
|---|---|---|
| 1 · Base | H-01, H-03, H-04, aislamiento, fuga de placa/VIN | En revisión |
| 2 · Inventario | H-05 a H-08 | Pendiente |
| 3 · Ficha y compartir | H-09, H-10, H-11, H-02, H-25 | Pendiente |
| 4 · Red | H-12 a H-15 | Pendiente |
| 5 · Leads y cumplimiento | H-17 a H-21 | Pendiente |
| 6 · Web y salida | H-22, H-24, H-26 | Pendiente |
