-- =====================================================================
-- 0013 · Coincidencias con aliados (cruce de negocios)
--
-- Dos sentidos, nunca con datos del cliente:
--  1. Mi lead en "Buscándole carro" → carros de mi inventario y de la red
--     que calzan con sus criterios (lead_matches / lead_match_counts).
--  2. "Busco…" que otro aliado publicó desde su lead → los veo si calzan con
--     mi inventario (request_matches_for_me). Cuando abro uno queda registrado
--     y quien lo pidió ve quién lo abrió y cuándo (network_request_views):
--     trazabilidad para la cláusula de no elusión del contrato de red.
--
-- Criterios (leads.wants): tipo = vehicle_class, marca = nombre de la marca,
-- anio_min, precio_max (se tolera 5 % por encima: hay negociación),
-- ciudad = código DANE. 'notas' nunca sale a la red (texto libre, puede traer
-- datos personales).
-- =====================================================================

create or replace function app.wants_match(
  w jsonb, p_class text, p_make text, p_year int, p_price bigint, p_city text)
returns boolean language sql immutable as $$
  select w is not null and w <> '{}'::jsonb
     and (w->>'tipo' is null or w->>'tipo' = p_class)
     and (w->>'marca' is null or lower(btrim(w->>'marca')) = lower(p_make))
     and (w->>'anio_min' is null or p_year >= (w->>'anio_min')::int)
     and (w->>'precio_max' is null or p_price <= ((w->>'precio_max')::bigint * 105) / 100)
     and (w->>'ciudad' is null or w->>'ciudad' = p_city)
$$;

-- Marca de una versión del catálogo.
create or replace function app.make_name_of(p_version int) returns text
language sql stable as $$
  select m.name from app.catalog_versions v
    join app.catalog_lines l on l.id = v.line_id
    join app.catalog_makes m on m.id = l.make_id
   where v.id = p_version
$$;

-- ---------------------------------------------------------------------
-- 1. Carros que calzan con un lead (propios + red), solo disponibles
-- ---------------------------------------------------------------------
create or replace function app.lead_matches(p_lead uuid)
returns table (vehicle_id uuid, org_id uuid, org_name text, is_own boolean, version_id int,
               model_year int, price_cop bigint, location_city_code text,
               ally_commission_pct numeric, ally_commission_fixed_cop bigint)
language sql stable security invoker set search_path = app, extensions, public, pg_temp as $$
  with l as (
    select org_id, wants, vehicle_id from app.leads
     where id = p_lead and anonymized_at is null and wants is not null and wants <> '{}'::jsonb
  )
  select n.id, n.org_id, n.org_name, n.org_id = l.org_id, n.version_id, n.model_year, n.price_cop,
         n.location_city_code, n.ally_commission_pct, n.ally_commission_fixed_cop
    from l join app.network_vehicles n on n.status = 'disponible' and n.org_id <> l.org_id
   where app.wants_match(l.wants, n.vehicle_class, app.make_name_of(n.version_id), n.model_year, n.price_cop, n.location_city_code)
  union
  select v.id, v.org_id, o.display_name, true, v.version_id, v.model_year, v.price_cop,
         v.location_city_code, null::numeric, null::bigint
    from l join app.vehicles v on v.org_id = l.org_id and v.status = 'disponible'
    join app.organizations o on o.id = v.org_id
   where app.wants_match(l.wants, v.vehicle_class, app.make_name_of(v.version_id), v.model_year, v.price_cop, v.location_city_code)
  order by 4 desc, 7
  limit 50
$$;
revoke all on function app.lead_matches(uuid) from public;
grant execute on function app.lead_matches(uuid) to authenticated;

-- Conteo por lead para el tablero (solo leads en "Buscándole carro").
create or replace function app.lead_match_counts(p_org uuid)
returns table (lead_id uuid, matches bigint)
language sql stable security invoker set search_path = app, extensions, public, pg_temp as $$
  select l.id, (select count(*) from app.lead_matches(l.id))
    from app.leads l
   where l.org_id = p_org and l.stage::text = 'buscando' and l.anonymized_at is null
$$;
revoke all on function app.lead_match_counts(uuid) from public;
grant execute on function app.lead_match_counts(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 2. "Busco…" publicado desde un lead
-- ---------------------------------------------------------------------
alter table app.network_requests
  add column if not exists lead_id uuid references app.leads(id) on delete set null;
create index if not exists ix_netreq_live on app.network_requests(network_id, expires_at);

create or replace function app.publish_lead_request(p_lead uuid)
returns uuid
language plpgsql security invoker set search_path = app, extensions, public, pg_temp as $$
declare
  l      app.leads;
  v_net  uuid;
  v_crit jsonb;
  v_sum  text;
  v_id   uuid;
begin
  select * into l from app.leads where id = p_lead;
  if not found or not exists (select 1 from app.my_writer_org_ids() w where w = l.org_id) then
    raise exception 'Lead no encontrado o sin permiso' using errcode = '42501';
  end if;
  if l.anonymized_at is not null or l.stage::text <> 'buscando' then
    raise exception 'Solo se piden a la red los leads en Buscándole carro' using errcode = 'P0001';
  end if;
  v_crit := l.wants - 'notas';
  if v_crit is null or v_crit = '{}'::jsonb then
    raise exception 'Registra qué busca el cliente' using errcode = 'P0001';
  end if;
  select network_id into v_net from app.network_members
   where org_id = l.org_id and status = 'activo' order by joined_at limit 1;
  if v_net is null then
    raise exception 'Tu empresa no está activa en ninguna red' using errcode = 'P0001';
  end if;
  -- Un pedido vivo por lead: se renueva en vez de duplicar.
  select id into v_id from app.network_requests where lead_id = p_lead and expires_at > now();
  if v_id is not null then
    return v_id;
  end if;

  v_sum := concat_ws(' · ',
    'Busco ' || coalesce(v_crit->>'tipo', 'vehículo'),
    v_crit->>'marca',
    case when v_crit ? 'anio_min' then (v_crit->>'anio_min') || ' en adelante' end,
    case when v_crit ? 'precio_max' then 'hasta $' || to_char((v_crit->>'precio_max')::bigint, 'FM999G999G999G999') end,
    v_crit->>'ciudad');
  insert into app.network_requests (network_id, org_id, criteria, summary, lead_id)
  values (v_net, l.org_id, v_crit, v_sum, p_lead)
  returning id into v_id;
  insert into app.lead_activities (lead_id, kind, body, user_id)
  values (p_lead, 'nota', 'Pedido publicado en la red: ' || v_sum, app.current_user_id());
  return v_id;
end $$;
revoke all on function app.publish_lead_request(uuid) from public;
grant execute on function app.publish_lead_request(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Trazabilidad: quién abrió cada pedido
-- ---------------------------------------------------------------------
create table if not exists app.network_request_views (
  request_id  uuid not null references app.network_requests(id) on delete cascade,
  org_id      uuid not null references app.organizations(id),
  user_id     uuid references app.users(id),
  viewed_at   timestamptz not null default now(),
  primary key (request_id, org_id)
);
alter table app.network_request_views enable row level security;
alter table app.network_request_views force row level security;
grant select on app.network_request_views to authenticated;
drop policy if exists nrv_read on app.network_request_views;
create policy nrv_read on app.network_request_views for select to authenticated
  using (org_id in (select app.my_org_ids())
         or exists (select 1 from app.network_requests r where r.id = request_id and r.org_id in (select app.my_org_ids())));

-- Pedidos de otros aliados que calzan con MI inventario disponible en la red.
create or replace function app.request_matches_for_me(p_org uuid)
returns table (request_id uuid, requester_org_id uuid, requester_name text, requester_phone text,
               summary text, created_at timestamptz, expires_at timestamptz,
               vehicle_id uuid, version_id int, model_year int, price_cop bigint, viewed_at timestamptz)
language sql stable security invoker set search_path = app, extensions, public, pg_temp as $$
  select r.id, r.org_id, a.display_name, a.phone, r.summary, r.created_at, r.expires_at,
         v.id, v.version_id, v.model_year, v.price_cop, rv.viewed_at
    from app.network_requests r
    join app.network_allies a on a.org_id = r.org_id
    join app.vehicles v on v.org_id = p_org and v.status = 'disponible' and v.visibility in ('red','publica')
    left join app.network_request_views rv on rv.request_id = r.id and rv.org_id = p_org
   where r.org_id <> p_org and r.expires_at > now()
     and p_org in (select app.my_org_ids())
     and app.wants_match(r.criteria, v.vehicle_class, app.make_name_of(v.version_id), v.model_year, v.price_cop, v.location_city_code)
   order by r.created_at desc
   limit 100
$$;
revoke all on function app.request_matches_for_me(uuid) from public;
grant execute on function app.request_matches_for_me(uuid) to authenticated;

create or replace function app.mark_request_viewed(p_request uuid, p_org uuid)
returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if not exists (select 1 from app.my_org_ids() m where m = p_org) then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if not exists (select 1 from app.network_requests r
                  where r.id = p_request and r.org_id <> p_org
                    and r.org_id in (select app.my_network_org_ids())) then
    raise exception 'Pedido no encontrado' using errcode = '42501';
  end if;
  insert into app.network_request_views (request_id, org_id, user_id)
  values (p_request, p_org, app.current_user_id())
  on conflict (request_id, org_id) do nothing;
end $$;
revoke all on function app.mark_request_viewed(uuid, uuid) from public;
grant execute on function app.mark_request_viewed(uuid, uuid) to authenticated;

-- Quién abrió los pedidos de un lead mío.
create or replace view app.lead_request_views with (security_invoker = true) as
select r.lead_id, r.id as request_id, r.summary, r.expires_at, rv.viewed_at, o.display_name as viewer_name
  from app.network_requests r
  left join app.network_request_views rv on rv.request_id = r.id
  left join app.network_allies o on o.org_id = rv.org_id
 where r.lead_id is not null and r.org_id in (select app.my_org_ids());
grant select on app.lead_request_views to authenticated;
