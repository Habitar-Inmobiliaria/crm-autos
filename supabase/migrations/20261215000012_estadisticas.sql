-- =====================================================================
-- Panel de estadísticas del aliado (entrega 1): entradas y salidas de
-- inventario y tiempo de venta.
--
-- Por qué una tabla nueva: app.vehicles solo guarda el estado actual. Sin
-- el momento en que un vehículo pasó a 'disponible' o a 'vendido' no se
-- puede medir cuántos entran o salen por periodo ni cuánto tardan en
-- venderse. app.vehicle_status_events guarda cada cambio de estado.
--
-- Datos personales: ninguno. Solo id del vehículo, organización, estados
-- y fecha (ni placa, ni propietario, ni contactos).
-- =====================================================================

create table if not exists app.vehicle_status_events (
  id           bigserial primary key,
  -- Sin FK: un borrador se puede borrar y su historial no debe impedirlo.
  vehicle_id   uuid not null,
  org_id       uuid not null references app.organizations(id),
  from_status  app.vehicle_status,
  to_status    app.vehicle_status not null,
  at           timestamptz not null default now()
);
create index if not exists ix_vse_org_at on app.vehicle_status_events(org_id, at);
create index if not exists ix_vse_vehicle on app.vehicle_status_events(vehicle_id, at);

-- Solo inserción: el historial no se corrige a mano.
create trigger vehicle_status_events_ro before update or delete on app.vehicle_status_events
  for each row execute function app.trg_block_mutation();

alter table app.vehicle_status_events enable row level security;
alter table app.vehicle_status_events force row level security;
revoke all on app.vehicle_status_events from anon, authenticated;
grant select on app.vehicle_status_events to authenticated;
create policy vse_own_read on app.vehicle_status_events for select to authenticated
  using (org_id in (select app.my_org_ids()) or app.is_staff());
-- No hay política de insert: solo escribe el disparador (security definer).

create or replace function app.trg_vehicle_status_event() returns trigger
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into app.vehicle_status_events(vehicle_id, org_id, from_status, to_status)
    values (new.id, new.org_id, case when tg_op = 'UPDATE' then old.status end, new.status);
  end if;
  return new;
end $$;
revoke all on function app.trg_vehicle_status_event() from public;
create trigger vehicle_status_event after insert or update of status on app.vehicles
  for each row execute function app.trg_vehicle_status_event();

-- Historial previo: se reconstruye desde audit_log (que ya registra cada
-- insert/update de vehicles desde la migración 0001).
insert into app.vehicle_status_events(vehicle_id, org_id, from_status, to_status, at)
select (a.row_id)::uuid,
       (a.new_data->>'org_id')::uuid,
       (a.old_data->>'status')::app.vehicle_status,
       (a.new_data->>'status')::app.vehicle_status,
       a.at
  from app.audit_log a
 where a.table_name = 'vehicles'
   and a.action in ('INSERT','UPDATE')
   and (a.action = 'INSERT' or a.old_data->>'status' is distinct from a.new_data->>'status')
   and not exists (select 1 from app.vehicle_status_events e where e.vehicle_id = (a.row_id)::uuid)
 order by a.id;

-- ---------------------------------------------------------------------
-- Indicadores de una organización en un periodo [p_from, p_to).
-- security invoker: RLS decide qué filas ve quien llama. Además exige
-- membresía (o staff) para no devolver ceros engañosos a un tercero.
--
-- Definiciones (zona horaria America/Bogota):
--   entrada   = primera vez que el vehículo pasa a 'disponible'.
--   vendido   = hoy está 'vendido' y su último paso a 'vendido' cae en el periodo.
--   retirado  = igual, con 'retirado'.
--   días para vender = desde la entrada hasta el último paso a 'vendido'.
--   inventario activo = hoy en 'disponible' o 'separado'.
--   envejecido = activo con más de 60 días desde su entrada.
-- ---------------------------------------------------------------------
create or replace function app.org_inventory_stats(p_org uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security invoker set search_path = app, pg_temp as $$
declare
  tz constant text := 'America/Bogota';
  t_from timestamptz := (p_from::timestamp at time zone tz);
  t_to   timestamptz := (p_to::timestamp at time zone tz);
  result jsonb;
begin
  if p_from is null or p_to is null or p_to <= p_from then
    raise exception 'Periodo inválido';
  end if;
  if p_to - p_from > 731 then
    raise exception 'El periodo máximo es de dos años';
  end if;
  if not (p_org in (select app.my_org_ids()) or app.is_staff()) then
    raise exception 'Sin acceso a esta organización' using errcode = '42501';
  end if;

  with ev as (
    select e.vehicle_id, e.to_status, e.at
      from app.vehicle_status_events e
     where e.org_id = p_org
  ),
  per_vehicle as (
    select vehicle_id,
           min(at) filter (where to_status = 'disponible') as entered_at,
           max(at) filter (where to_status = 'vendido')    as sold_at,
           max(at) filter (where to_status = 'retirado')   as retired_at
      from ev group by vehicle_id
  ),
  cur as (
    select v.id, v.status, v.price_cop, p.entered_at, p.sold_at, p.retired_at
      from app.vehicles v
      left join per_vehicle p on p.vehicle_id = v.id
     where v.org_id = p_org
  ),
  sold as (
    select extract(epoch from (sold_at - entered_at)) / 86400.0 as days
      from cur
     where status = 'vendido' and sold_at >= t_from and sold_at < t_to
  ),
  months as (
    select generate_series(date_trunc('month', p_from::timestamp),
                           date_trunc('month', (p_to - 1)::timestamp),
                           interval '1 month') as m
  )
  select jsonb_build_object(
    'desde', p_from, 'hasta', p_to,
    'entradas',  (select count(*) from cur where entered_at >= t_from and entered_at < t_to),
    'vendidos',  (select count(*) from sold),
    'retirados', (select count(*) from cur where status = 'retirado' and retired_at >= t_from and retired_at < t_to),
    'dias_venta_promedio', (select round(avg(days)::numeric, 1) from sold where days is not null),
    'dias_venta_mediana',  (select round((percentile_cont(0.5) within group (order by days))::numeric, 1)
                              from sold where days is not null),
    'vendidos_sin_fecha_entrada', (select count(*) from sold where days is null),
    'activos',      (select count(*) from cur where status in ('disponible','separado')),
    'separados',    (select count(*) from cur where status = 'separado'),
    'envejecidos',  (select count(*) from cur where status in ('disponible','separado')
                       and entered_at < now() - interval '60 days'),
    'valor_publicado_activo', (select coalesce(sum(price_cop), 0) from cur where status in ('disponible','separado')),
    'por_mes', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'mes', to_char(m, 'YYYY-MM'),
               'entradas',  (select count(*) from cur where (entered_at at time zone tz) >= m and (entered_at at time zone tz) < m + interval '1 month'),
               'vendidos',  (select count(*) from cur where status = 'vendido' and (sold_at at time zone tz) >= m and (sold_at at time zone tz) < m + interval '1 month'),
               'retirados', (select count(*) from cur where status = 'retirado' and (retired_at at time zone tz) >= m and (retired_at at time zone tz) < m + interval '1 month')
             ) order by m), '[]'::jsonb)
        from months)
  ) into result;
  return result;
end $$;
revoke all on function app.org_inventory_stats(uuid, date, date) from public, anon;
grant execute on function app.org_inventory_stats(uuid, date, date) to authenticated;
