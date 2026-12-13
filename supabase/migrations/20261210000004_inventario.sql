-- =====================================================================
-- Sprint 2 · Inventario (H-05 a H-08)
--
-- 1. Permisos por rol: "solo lectura" ya no puede escribir. En el esquema
--    v0.1 cualquier miembro (incluido solo_lectura) podía crear y editar.
-- 2. Archivos: cada foto o mandato debe ser de la misma organización que
--    el vehículo (antes se podía enlazar un archivo ajeno).
-- 3. No se pueden borrar fotos de un vehículo publicado si quedan menos de 8.
-- 4. Catálogo inicial (15 marcas) y clase de vehículo cerrada.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Organizaciones donde puedo escribir (owner/admin con MFA, asesor)
-- ---------------------------------------------------------------------
create or replace function app.my_writer_org_ids() returns setof uuid
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select org_id from app.memberships
   where user_id = app.current_user_id()
     and (role = 'asesor' or (role in ('owner','admin') and app.session_is_aal2()))
$$;
grant execute on function app.my_writer_org_ids() to authenticated;

-- Vehículos
drop policy if exists veh_own_write  on app.vehicles;
drop policy if exists veh_own_update on app.vehicles;
create policy veh_insert on app.vehicles for insert to authenticated
  with check (org_id in (select app.my_writer_org_ids()));
create policy veh_update on app.vehicles for update to authenticated
  using (org_id in (select app.my_writer_org_ids())) with check (org_id in (select app.my_writer_org_ids()));

-- Fotos y documentos del vehículo
drop policy if exists media_own on app.vehicle_media;
create policy media_read on app.vehicle_media for select to authenticated
  using (exists (select 1 from app.vehicles v where v.id = vehicle_id and v.org_id in (select app.my_org_ids())));
create policy media_write on app.vehicle_media for insert to authenticated
  with check (exists (select 1 from app.vehicles v where v.id = vehicle_id and v.org_id in (select app.my_writer_org_ids())));
create policy media_update on app.vehicle_media for update to authenticated
  using (exists (select 1 from app.vehicles v where v.id = vehicle_id and v.org_id in (select app.my_writer_org_ids())))
  with check (exists (select 1 from app.vehicles v where v.id = vehicle_id and v.org_id in (select app.my_writer_org_ids())));
create policy media_delete on app.vehicle_media for delete to authenticated
  using (exists (select 1 from app.vehicles v where v.id = vehicle_id and v.org_id in (select app.my_writer_org_ids())));

drop policy if exists files_insert on app.files;
create policy files_insert on app.files for insert to authenticated
  with check (org_id in (select app.my_writer_org_ids()) and uploaded_by = app.current_user_id());

drop policy if exists owner_data_own on app.vehicle_owner_data;
create policy owner_data_read on app.vehicle_owner_data for select to authenticated
  using (exists (select 1 from app.vehicles v where v.id = vehicle_id and v.org_id in (select app.my_org_ids())));
create policy owner_data_write on app.vehicle_owner_data for all to authenticated
  using (exists (select 1 from app.vehicles v where v.id = vehicle_id and v.org_id in (select app.my_writer_org_ids())))
  with check (exists (select 1 from app.vehicles v where v.id = vehicle_id and v.org_id in (select app.my_writer_org_ids())));

-- CRM: lectura para todos los miembros, escritura solo para quien puede escribir.
do $$
declare t text;
begin
  foreach t in array array['contacts','data_consents','leads','communications'] loop
    execute format('drop policy if exists %I on app.%I', t || '_own', t);
    execute format('drop policy if exists %I on app.%I', replace(t, 'data_consents', 'consents') || '_own', t);
    execute format('drop policy if exists %I on app.%I', replace(t, 'communications', 'comm') || '_own', t);
    execute format('create policy %I on app.%I for select to authenticated using (org_id in (select app.my_org_ids()))', t || '_read', t);
    execute format('create policy %I on app.%I for insert to authenticated with check (org_id in (select app.my_writer_org_ids()))', t || '_insert', t);
    execute format('create policy %I on app.%I for update to authenticated using (org_id in (select app.my_writer_org_ids())) with check (org_id in (select app.my_writer_org_ids()))', t || '_update', t);
  end loop;
end $$;

drop policy if exists share_insert on app.share_links;
create policy share_insert on app.share_links for insert to authenticated
  with check (shared_by_org in (select app.my_writer_org_ids()) and shared_by_user = app.current_user_id());
drop policy if exists netreq_insert on app.network_requests;
create policy netreq_insert on app.network_requests for insert to authenticated
  with check (org_id in (select app.my_writer_org_ids()));

-- ---------------------------------------------------------------------
-- 2. Archivos: propósito y pertenencia
-- ---------------------------------------------------------------------
alter table app.files add column purpose text not null default 'foto'
  check (purpose in ('foto','video','peritaje','mandato','identidad','rut','camara_comercio','consulta_runt'));
alter table app.files add constraint files_bytes_limit check (bytes is null or bytes <= 15 * 1024 * 1024);

create or replace function app.trg_same_org_file() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare v_org uuid; f_org uuid; f_purpose text;
begin
  if tg_table_name = 'vehicle_media' then
    select org_id into v_org from app.vehicles where id = new.vehicle_id;
    select org_id, purpose into f_org, f_purpose from app.files where id = new.file_id;
    if f_org is distinct from v_org then raise exception 'El archivo no pertenece a esta organización' using errcode = '42501'; end if;
    if new.kind = 'foto' and f_purpose <> 'foto' then raise exception 'El archivo no es una foto'; end if;
  elsif tg_table_name = 'vehicles' and new.sale_mandate_file_id is not null
        and new.sale_mandate_file_id is distinct from (case when tg_op = 'UPDATE' then old.sale_mandate_file_id end) then
    select org_id, purpose into f_org, f_purpose from app.files where id = new.sale_mandate_file_id;
    if f_org is distinct from new.org_id then raise exception 'El mandato no pertenece a esta organización' using errcode = '42501'; end if;
    if f_purpose <> 'mandato' then raise exception 'El archivo no es un soporte de propiedad o mandato'; end if;
  end if;
  return new;
end $$;
create trigger media_same_org before insert or update on app.vehicle_media
  for each row execute function app.trg_same_org_file();
create trigger vehicle_mandate_same_org before insert or update of sale_mandate_file_id on app.vehicles
  for each row execute function app.trg_same_org_file();

-- No dejar un vehículo publicado con menos de 8 fotos.
create or replace function app.trg_media_keep_minimum() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if old.kind = 'foto' and exists (
       select 1 from app.vehicles v where v.id = old.vehicle_id
          and v.visibility in ('red','publica') and v.status in ('disponible','separado'))
     and (select count(*) from app.vehicle_media m where m.vehicle_id = old.vehicle_id and m.kind = 'foto' and m.id <> old.id) < 8 then
    raise exception 'El vehículo está publicado: pásalo a privado antes de dejarlo con menos de 8 fotos';
  end if;
  return old;
end $$;
create trigger media_keep_minimum before delete on app.vehicle_media
  for each row execute function app.trg_media_keep_minimum();

create index if not exists ix_media_vehicle on app.vehicle_media(vehicle_id, kind, sort_order);
create index if not exists ix_vehicles_org on app.vehicles(org_id, status, updated_at desc);

-- ---------------------------------------------------------------------
-- 3. Qué le falta a un vehículo para publicarse (para explicarlo en pantalla)
-- ---------------------------------------------------------------------
create or replace function app.publish_blockers(p_vehicle uuid) returns text[]
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select array_remove(array[
    case when o.kyc_status <> 'verificado' then 'identidad_sin_verificar' end,
    case when v.sale_mandate_file_id is null then 'sin_mandato' end,
    case when (select count(*) from app.vehicle_media m where m.vehicle_id = v.id and m.kind = 'foto') < 8 then 'menos_de_8_fotos' end
  ], null)
  from app.vehicles v join app.organizations o on o.id = v.org_id
  where v.id = p_vehicle and v.org_id in (select app.my_org_ids())
$$;
grant execute on function app.publish_blockers(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Clase de vehículo y catálogo
-- ---------------------------------------------------------------------
alter table app.vehicles add constraint vehicles_class_check
  check (vehicle_class in ('automovil','camioneta','campero','pickup','van','moto'));
alter table app.vehicles add constraint vehicles_service_check
  check (service_type in ('particular','publico','oficial'));
alter table app.vehicles add constraint vehicles_price_sane check (price_cop between 1000000 and 5000000000);
alter table app.catalog_versions add column is_generic boolean not null default false;
-- Catálogo inicial: 15 marcas con más usados en Colombia y sus líneas comunes.
-- Las versiones exactas (cilindraje, caja, código Fasecolda) quedan pendientes: cada
-- línea trae una versión genérica marcada is_generic hasta cargar la fuente oficial.
insert into app.catalog_makes (name) values
 ('Chevrolet'),
 ('Renault'),
 ('Mazda'),
 ('Kia'),
 ('Toyota'),
 ('Nissan'),
 ('Hyundai'),
 ('Volkswagen'),
 ('Ford'),
 ('Suzuki'),
 ('Mitsubishi'),
 ('Honda'),
 ('Mercedes-Benz'),
 ('BMW'),
 ('Peugeot')
on conflict (name) do nothing;
insert into app.catalog_lines (make_id, name)
select mk.id, l.name from (values
 ('Chevrolet', 'Spark'),
 ('Chevrolet', 'Spark GT'),
 ('Chevrolet', 'Sail'),
 ('Chevrolet', 'Onix'),
 ('Chevrolet', 'Aveo'),
 ('Chevrolet', 'Beat'),
 ('Chevrolet', 'Joy'),
 ('Chevrolet', 'Tracker'),
 ('Chevrolet', 'Captiva'),
 ('Chevrolet', 'Cruze'),
 ('Chevrolet', 'Optra'),
 ('Chevrolet', 'Equinox'),
 ('Chevrolet', 'Colorado'),
 ('Chevrolet', 'D-Max'),
 ('Chevrolet', 'N300'),
 ('Renault', 'Sandero'),
 ('Renault', 'Stepway'),
 ('Renault', 'Logan'),
 ('Renault', 'Duster'),
 ('Renault', 'Kwid'),
 ('Renault', 'Clio'),
 ('Renault', 'Twingo'),
 ('Renault', 'Symbol'),
 ('Renault', 'Captur'),
 ('Renault', 'Koleos'),
 ('Renault', 'Oroch'),
 ('Renault', 'Mégane'),
 ('Mazda', '2'),
 ('Mazda', '3'),
 ('Mazda', '6'),
 ('Mazda', 'CX-3'),
 ('Mazda', 'CX-30'),
 ('Mazda', 'CX-5'),
 ('Mazda', 'CX-50'),
 ('Mazda', 'CX-9'),
 ('Mazda', 'BT-50'),
 ('Mazda', 'Allegro'),
 ('Kia', 'Picanto'),
 ('Kia', 'Rio'),
 ('Kia', 'Soluto'),
 ('Kia', 'Cerato'),
 ('Kia', 'Stonic'),
 ('Kia', 'Seltos'),
 ('Kia', 'Sportage'),
 ('Kia', 'Sorento'),
 ('Kia', 'Niro'),
 ('Kia', 'Carens'),
 ('Toyota', 'Yaris'),
 ('Toyota', 'Corolla'),
 ('Toyota', 'Corolla Cross'),
 ('Toyota', 'RAV4'),
 ('Toyota', 'Rush'),
 ('Toyota', 'Fortuner'),
 ('Toyota', 'Hilux'),
 ('Toyota', 'Prado'),
 ('Toyota', 'Land Cruiser'),
 ('Toyota', '4Runner'),
 ('Nissan', 'March'),
 ('Nissan', 'Versa'),
 ('Nissan', 'Tiida'),
 ('Nissan', 'Sentra'),
 ('Nissan', 'Kicks'),
 ('Nissan', 'Qashqai'),
 ('Nissan', 'X-Trail'),
 ('Nissan', 'Frontier'),
 ('Nissan', 'Navara'),
 ('Hyundai', 'i10'),
 ('Hyundai', 'Grand i10'),
 ('Hyundai', 'Accent'),
 ('Hyundai', 'Elantra'),
 ('Hyundai', 'Venue'),
 ('Hyundai', 'Creta'),
 ('Hyundai', 'Kona'),
 ('Hyundai', 'Tucson'),
 ('Hyundai', 'Santa Fe'),
 ('Volkswagen', 'Gol'),
 ('Volkswagen', 'Voyage'),
 ('Volkswagen', 'Fox'),
 ('Volkswagen', 'Polo'),
 ('Volkswagen', 'Virtus'),
 ('Volkswagen', 'Jetta'),
 ('Volkswagen', 'Nivus'),
 ('Volkswagen', 'T-Cross'),
 ('Volkswagen', 'Tiguan'),
 ('Volkswagen', 'Amarok'),
 ('Ford', 'Fiesta'),
 ('Ford', 'Focus'),
 ('Ford', 'EcoSport'),
 ('Ford', 'Escape'),
 ('Ford', 'Territory'),
 ('Ford', 'Edge'),
 ('Ford', 'Explorer'),
 ('Ford', 'Bronco'),
 ('Ford', 'Ranger'),
 ('Suzuki', 'Alto'),
 ('Suzuki', 'Celerio'),
 ('Suzuki', 'Swift'),
 ('Suzuki', 'Baleno'),
 ('Suzuki', 'Ertiga'),
 ('Suzuki', 'S-Cross'),
 ('Suzuki', 'Vitara'),
 ('Suzuki', 'Grand Vitara'),
 ('Suzuki', 'Jimny'),
 ('Mitsubishi', 'Lancer'),
 ('Mitsubishi', 'ASX'),
 ('Mitsubishi', 'Eclipse Cross'),
 ('Mitsubishi', 'Outlander'),
 ('Mitsubishi', 'Montero'),
 ('Mitsubishi', 'Montero Sport'),
 ('Mitsubishi', 'L200'),
 ('Honda', 'Fit'),
 ('Honda', 'City'),
 ('Honda', 'Civic'),
 ('Honda', 'WR-V'),
 ('Honda', 'HR-V'),
 ('Honda', 'CR-V'),
 ('Honda', 'Pilot'),
 ('Mercedes-Benz', 'Clase A'),
 ('Mercedes-Benz', 'Clase C'),
 ('Mercedes-Benz', 'Clase E'),
 ('Mercedes-Benz', 'GLA'),
 ('Mercedes-Benz', 'GLC'),
 ('Mercedes-Benz', 'GLE'),
 ('BMW', 'Serie 1'),
 ('BMW', 'Serie 3'),
 ('BMW', 'Serie 5'),
 ('BMW', 'X1'),
 ('BMW', 'X3'),
 ('BMW', 'X5'),
 ('Peugeot', '208'),
 ('Peugeot', '2008'),
 ('Peugeot', '301'),
 ('Peugeot', '308'),
 ('Peugeot', '3008'),
 ('Peugeot', '5008')
) as l(make, name) join app.catalog_makes mk on mk.name = l.make
on conflict (make_id, name) do nothing;
insert into app.catalog_versions (line_id, name, is_generic)
select id, 'Versión por confirmar', true from app.catalog_lines
on conflict do nothing;
