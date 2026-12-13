-- =====================================================================
-- Sprint 3 · Ficha pública y enlaces para compartir (H-10, H-11)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Vista pública: solo organizaciones activas y verificadas, con los
--    datos de identificación que exige la Ley 1480 (arts. 50 y 53) y los
--    nombres del catálogo. Nunca placa completa, VIN, motor ni dueño.
--    Las columnas nuevas van al final (create or replace view lo exige).
-- ---------------------------------------------------------------------
create or replace view app.public_vehicles with (security_barrier) as
select v.id, v.org_id, v.model_year, v.vehicle_class, v.color, v.mileage_km, v.features,
       v.price_cop, v.negotiable, v.accepts_tradein, v.financeable, v.location_city_code, v.location_zone,
       v.description, v.plate_last_char, v.version_id, v.published_at,
       oi.legal_name as seller_name, oi.phone as seller_phone, oi.address as seller_address,
       v.status, v.service_type,
       mk.name as make_name, ln.name as line_name, cv.name as version_name, cv.is_generic as version_is_generic,
       o.slug as org_slug, o.display_name as org_name,
       oi.doc_type as seller_doc_type, oi.doc_number as seller_doc_number,
       oi.email::text as seller_email, oi.city_code as seller_city_code
from app.vehicles v
join app.organizations o on o.id = v.org_id and o.is_active and o.kyc_status = 'verificado'
join app.org_identity oi on oi.org_id = v.org_id and oi.verified_at is not null
left join app.catalog_versions cv on cv.id = v.version_id
left join app.catalog_lines ln on ln.id = cv.line_id
left join app.catalog_makes mk on mk.id = ln.make_id
where v.visibility = 'publica' and v.status in ('disponible','separado');

revoke all on app.public_vehicles from public;
grant select on app.public_vehicles to anon, authenticated;

-- Fotos de los vehículos públicos (sin storage_key ni datos del archivo).
create or replace view app.public_vehicle_photos with (security_barrier) as
select m.vehicle_id, m.file_id, m.angle, m.sort_order
  from app.vehicle_media m
  join app.public_vehicles p on p.id = m.vehicle_id
 where m.kind = 'foto';

revoke all on app.public_vehicle_photos from public;
grant select on app.public_vehicle_photos to anon, authenticated;

-- El servidor necesita la llave del objeto en R2 solo para fotos públicas.
create or replace function app.public_photo_file(p_file uuid)
returns table (storage_key text, mime text)
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select f.storage_key, f.mime
    from app.files f
   where f.id = p_file
     and f.mime like 'image/%'
     and exists (select 1 from app.public_vehicle_photos p where p.file_id = f.id)
$$;
revoke all on function app.public_photo_file(uuid) from public;
grant execute on function app.public_photo_file(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Enlaces para compartir: solo por función. El insert directo permitía
--    crear un enlace a cualquier vehicle_id (incluso privado o ajeno).
-- ---------------------------------------------------------------------
drop policy if exists share_insert on app.share_links;
revoke insert on app.share_links from authenticated;

-- Crea (o reutiliza) el enlace del usuario para un vehículo público de su
-- organización o de su red. 'con_marca' exige identidad verificada propia,
-- porque la ficha mostrará los datos de quien comparte.
create or replace function app.create_share_link(p_org uuid, p_vehicle uuid, p_mode text)
returns text
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  v_user uuid := app.current_user_id();
  v_code text;
  v_alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_bytes bytea;
begin
  if v_user is null or p_org not in (select app.my_org_ids()) then
    raise exception 'No perteneces a esa organización';
  end if;
  if p_mode not in ('con_marca','en_blanco') then
    raise exception 'Modo inválido';
  end if;
  if not exists (
    select 1 from app.public_vehicles p
     where p.id = p_vehicle
       and (p.org_id = p_org or p.org_id in (select app.my_network_org_ids()))
  ) then
    raise exception 'El vehículo no está publicado o no está en tu red';
  end if;
  -- En blanco solo para el inventario propio: si un aliado comparte un carro
  -- de la red sin su marca, el comprador escribiría al dueño y la co-venta
  -- quedaría sin rastro.
  if p_mode = 'en_blanco' and not exists (select 1 from app.vehicles where id = p_vehicle and org_id = p_org) then
    raise exception 'Los carros de la red se comparten con tu marca';
  end if;
  if p_mode = 'con_marca' and not exists (
    select 1 from app.organizations o join app.org_identity oi on oi.org_id = o.id
     where o.id = p_org and o.kyc_status = 'verificado' and oi.verified_at is not null
  ) then
    raise exception 'Para compartir con tu marca, tu identidad comercial debe estar verificada';
  end if;

  select code into v_code from app.share_links
   where vehicle_id = p_vehicle and shared_by_org = p_org and shared_by_user = v_user and mode = p_mode;
  if v_code is not null then return v_code; end if;

  loop
    v_bytes := gen_random_bytes(8);
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
    end loop;
    begin
      insert into app.share_links (code, vehicle_id, shared_by_org, shared_by_user, mode)
      values (v_code, p_vehicle, p_org, v_user, p_mode);
      return v_code;
    exception when unique_violation then
      -- colisión de código: se intenta otro
    end;
  end loop;
end $$;
revoke all on function app.create_share_link(uuid, uuid, text) from public, anon;
grant execute on function app.create_share_link(uuid, uuid, text) to authenticated;

-- Resuelve un código para la ficha pública. Solo responde si el vehículo
-- sigue publicado. Los datos de quien comparte salen solo en 'con_marca'
-- y solo si su identidad está verificada.
create or replace function app.resolve_share_link(p_code text)
returns table (vehicle_id uuid, mode text, sharer_org_id uuid, sharer_name text, sharer_phone text, sharer_slug text)
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select s.vehicle_id, s.mode, s.shared_by_org,
         case when s.mode = 'con_marca' then o.display_name end,
         case when s.mode = 'con_marca' then oi.phone end,
         case when s.mode = 'con_marca' then o.slug::text end
    from app.share_links s
    join app.public_vehicles p on p.id = s.vehicle_id
    join app.organizations o on o.id = s.shared_by_org and o.is_active
    left join app.org_identity oi on oi.org_id = o.id and oi.verified_at is not null and o.kyc_status = 'verificado'
   where s.code = upper(p_code)
$$;
revoke all on function app.resolve_share_link(text) from public;
grant execute on function app.resolve_share_link(text) to anon, authenticated;

-- Cuenta una apertura. Separada de resolve para que la vista previa de
-- WhatsApp (que no ejecuta JavaScript) no infle el conteo.
create or replace function app.register_share_click(p_code text)
returns void
language sql volatile security definer set search_path = app, extensions, public, pg_temp as $$
  update app.share_links set clicks = clicks + 1 where code = upper(p_code)
$$;
revoke all on function app.register_share_click(text) from public;
grant execute on function app.register_share_click(text) to anon, authenticated;
