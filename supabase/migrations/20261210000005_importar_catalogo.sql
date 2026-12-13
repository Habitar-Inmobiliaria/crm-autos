-- =====================================================================
-- Importador del catálogo de versiones (marca, línea, versión, código).
-- Pensado para la guía de Fasecolda o cualquier fuente con licencia.
-- Idempotente: el código de la fuente identifica la versión.
-- Solo service_role (se corre desde la consola o un script, nunca desde la app).
-- =====================================================================
create unique index if not exists ux_versions_fasecolda on app.catalog_versions(fasecolda_code)
  where fasecolda_code is not null;
alter table app.catalog_versions add column if not exists source text;
alter table app.catalog_versions add column if not exists source_version text;   -- p. ej. 'fasecolda-2026-12'

create or replace function app.import_catalog_versions(p_rows jsonb, p_source text, p_source_version text)
returns table (makes_new int, lines_new int, versions_new int, versions_updated int)
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare m int; l int; vn int; vu int;
begin
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Se espera un arreglo JSON'; end if;

  create temp table _imp on commit drop as
  select trim(r->>'marca') as marca, trim(r->>'linea') as linea, trim(r->>'version') as version,
         nullif(r->>'anio_desde','')::int as anio_desde, nullif(r->>'anio_hasta','')::int as anio_hasta,
         nullif(trim(r->>'codigo'),'') as codigo, nullif(trim(r->>'carroceria'),'') as carroceria,
         nullif(r->>'cilindraje','')::int as cilindraje, nullif(trim(r->>'combustible'),'') as combustible,
         nullif(trim(r->>'transmision'),'') as transmision, nullif(trim(r->>'traccion'),'') as traccion
    from jsonb_array_elements(p_rows) r;

  if exists (select 1 from _imp where coalesce(marca,'') = '' or coalesce(linea,'') = '' or coalesce(version,'') = '' or codigo is null) then
    raise exception 'Hay filas sin marca, línea, versión o código';
  end if;
  if (select count(*) from _imp) <> (select count(distinct codigo) from _imp) then
    raise exception 'Hay códigos repetidos en el archivo';
  end if;

  insert into app.catalog_makes (name) select distinct marca from _imp on conflict (name) do nothing;
  get diagnostics m = row_count;
  insert into app.catalog_lines (make_id, name)
  select distinct mk.id, i.linea from _imp i join app.catalog_makes mk on mk.name = i.marca
  on conflict (make_id, name) do nothing;
  get diagnostics l = row_count;

  update app.catalog_versions v set
    name = i.version, year_from = i.anio_desde, year_to = i.anio_hasta, body_type = i.carroceria,
    engine_cc = i.cilindraje, fuel = i.combustible, transmission = i.transmision, traction = i.traccion,
    source = p_source, source_version = p_source_version
  from _imp i where v.fasecolda_code = i.codigo;
  get diagnostics vu = row_count;

  insert into app.catalog_versions (line_id, name, year_from, year_to, fasecolda_code, body_type, engine_cc,
                                    fuel, transmission, traction, is_generic, source, source_version)
  select ln.id, i.version, i.anio_desde, i.anio_hasta, i.codigo, i.carroceria, i.cilindraje,
         i.combustible, i.transmision, i.traccion, false, p_source, p_source_version
    from _imp i
    join app.catalog_makes mk on mk.name = i.marca
    join app.catalog_lines ln on ln.make_id = mk.id and ln.name = i.linea
   where not exists (select 1 from app.catalog_versions v where v.fasecolda_code = i.codigo)
  on conflict do nothing;
  get diagnostics vn = row_count;

  return query select m, l, vn, vu;
end $$;
revoke all on function app.import_catalog_versions(jsonb, text, text) from public, anon, authenticated;
grant execute on function app.import_catalog_versions(jsonb, text, text) to service_role;
