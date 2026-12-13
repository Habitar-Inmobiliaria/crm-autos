-- =====================================================================
-- Tarjetas de aliados, inventario de la red (H-12) y sitio Vitrina (H-22)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Aliados de mi red: solo datos comerciales verificados.
-- ---------------------------------------------------------------------
create or replace view app.network_allies with (security_barrier) as
select o.id as org_id, o.display_name, o.kind, o.slug::text as slug,
       oi.city_code, oi.phone, oi.email::text as email,
       (select count(*) from app.vehicles v
         where v.org_id = o.id and v.visibility in ('red','publica') and v.status in ('disponible','separado')) as vehicles_count,
       o.id in (select app.my_org_ids()) as is_mine
  from app.organizations o
  join app.org_identity oi on oi.org_id = o.id and oi.verified_at is not null
 where o.is_active and o.kyc_status = 'verificado'
   and o.id in (select app.my_network_org_ids());

revoke all on app.network_allies from public, anon;
grant select on app.network_allies to authenticated;

-- Foto principal y fotos de los carros de la red (solo para aliados de la red).
create or replace view app.network_vehicle_photos with (security_barrier) as
select m.vehicle_id, m.file_id, m.angle, m.sort_order
  from app.vehicle_media m
  join app.network_vehicles n on n.id = m.vehicle_id
 where m.kind = 'foto';

revoke all on app.network_vehicle_photos from public, anon;
grant select on app.network_vehicle_photos to authenticated;

create or replace function app.network_photo_file(p_file uuid)
returns table (storage_key text, mime text)
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select f.storage_key, f.mime
    from app.files f
   where f.id = p_file
     and f.mime like 'image/%'
     and exists (select 1 from app.network_vehicle_photos p where p.file_id = f.id)
$$;
revoke all on function app.network_photo_file(uuid) from public, anon;
grant execute on function app.network_photo_file(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Perfil público del aliado (cabecera de su Vitrina). Solo verificados.
-- ---------------------------------------------------------------------
create or replace view app.public_orgs with (security_barrier) as
select o.id as org_id, o.slug::text as slug, o.display_name, o.kind,
       oi.legal_name, oi.doc_type, oi.doc_number, oi.address, oi.city_code,
       oi.phone, oi.email::text as email
  from app.organizations o
  join app.org_identity oi on oi.org_id = o.id and oi.verified_at is not null
 where o.is_active and o.kyc_status = 'verificado';

revoke all on app.public_orgs from public;
grant select on app.public_orgs to anon, authenticated;
