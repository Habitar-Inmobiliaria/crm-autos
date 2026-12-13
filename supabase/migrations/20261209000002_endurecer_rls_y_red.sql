-- =====================================================================
-- Sprint 1 · Endurecimiento de seguridad sobre el esquema base
--
-- 1. Corrige la fuga conocida: la política veh_network dejaba ver placa,
--    VIN y número de motor de los vehículos de otros aliados. La red se
--    sirve ahora solo por la vista app.network_vehicles, sin esas columnas.
-- 2. Denegar por defecto: RLS activo en TODAS las tablas de app y ningún
--    privilegio para anon/authenticated salvo los que se conceden abajo.
-- 3. MFA en la base: un owner/admin sin sesión aal2 no ve su organización.
-- 4. Guardia de publicación: cubre también 'separado' y corre como definer.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Roles de Supabase (existen en Supabase; se crean si faltan en CI)
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

-- ---------------------------------------------------------------------
-- 1. Identidad de la sesión: usuario y nivel de autenticación (aal)
-- ---------------------------------------------------------------------
create or replace function app.jwt_claims() returns jsonb
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;

-- aal2 = la sesión pasó el segundo factor (TOTP) en Supabase Auth.
create or replace function app.session_is_aal2() returns boolean
language sql stable as $$ select app.jwt_claims()->>'aal' = 'aal2' $$;

-- Membresías efectivas: owner y admin solo cuentan con MFA (H-04).
create or replace function app.my_org_ids() returns setof uuid
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select org_id from app.memberships
   where user_id = app.current_user_id()
     and (role not in ('owner','admin') or app.session_is_aal2())
$$;

-- Organizaciones donde el usuario es owner o admin (con MFA).
create or replace function app.my_admin_org_ids() returns setof uuid
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select org_id from app.memberships
   where user_id = app.current_user_id()
     and role in ('owner','admin') and app.session_is_aal2()
$$;

-- Staff de la plataforma: siempre con MFA.
create or replace function app.is_staff() returns boolean
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select app.session_is_aal2() and coalesce(
    (select is_platform_staff from app.users where id = app.current_user_id()), false)
$$;

-- Organizaciones que comparten red activa con alguna de las mías.
create or replace function app.my_network_org_ids() returns setof uuid
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select distinct a.org_id
    from app.network_members a
    join app.network_members b on b.network_id = a.network_id
   where a.status = 'activo' and b.status = 'activo'
     and b.org_id in (select app.my_org_ids())
$$;

-- ---------------------------------------------------------------------
-- 2. Denegar por defecto
-- ---------------------------------------------------------------------
revoke all on schema app from public;
revoke all on all tables    in schema app from public, anon, authenticated;
revoke all on all sequences in schema app from public, anon, authenticated;
revoke all on all functions in schema app from public, anon, authenticated;
alter default privileges in schema app revoke all on tables    from public, anon, authenticated;
alter default privileges in schema app revoke all on sequences from public, anon, authenticated;
alter default privileges in schema app revoke all on functions from public, anon, authenticated;

grant usage on schema app to anon, authenticated, service_role;
grant all on all tables    in schema app to service_role;
grant all on all sequences in schema app to service_role;
grant execute on all functions in schema app to service_role;
alter default privileges in schema app grant all on tables    to service_role;
alter default privileges in schema app grant all on sequences to service_role;
alter default privileges in schema app grant execute on functions to service_role;

do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'app' loop
    execute format('alter table app.%I enable row level security', t.tablename);
    execute format('alter table app.%I force row level security', t.tablename);
  end loop;
end $$;
-- force RLS aplica también al dueño de la tabla; las funciones security definer
-- que deben saltarlo corren como postgres (superusuario en Supabase), que lo ignora.

-- Funciones que la aplicación puede llamar con la sesión del usuario.
grant execute on function app.current_user_id(), app.jwt_claims(), app.session_is_aal2(),
  app.my_org_ids(), app.my_admin_org_ids(), app.is_staff(), app.my_network_org_ids()
  to authenticated;

-- ---------------------------------------------------------------------
-- 3. Fuga de placa y VIN en la red (punto débil #1 del ERD)
-- ---------------------------------------------------------------------
drop policy if exists veh_network on app.vehicles;

-- Vista de red: solo columnas comerciales. Corre con privilegios de su dueño
-- (salta el RLS de la tabla) y por eso filtra ella misma por membresía.
create or replace view app.network_vehicles with (security_barrier) as
select v.id, v.org_id, o.display_name as org_name,
       v.version_id, v.model_year, v.vehicle_class, v.service_type, v.color,
       v.mileage_km, v.features, v.price_cop, v.negotiable, v.accepts_tradein,
       v.financeable, v.ally_commission_pct, v.ally_commission_fixed_cop,
       v.status, v.location_city_code, v.location_zone, v.description,
       v.plate_last_char, v.published_at
  from app.vehicles v
  join app.organizations o on o.id = v.org_id
 where v.visibility in ('red','publica')
   and v.status in ('disponible','separado')
   and o.is_active
   and v.org_id in (select app.my_network_org_ids());

revoke all on app.network_vehicles from public, anon;
grant select on app.network_vehicles to authenticated;

-- Vista pública (ficha y web): solo lectura para visitantes.
revoke all on app.public_vehicles from public;
grant select on app.public_vehicles to anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Guardia de publicación (Ley 1480 art. 53)
-- ---------------------------------------------------------------------
create or replace function app.trg_vehicle_publish_guard() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if new.visibility in ('red','publica') and new.status in ('disponible','separado') then
    if (select kyc_status from app.organizations where id = new.org_id) <> 'verificado' then
      raise exception 'La organización debe tener identidad verificada para publicar (Ley 1480 art. 53)';
    end if;
    if new.sale_mandate_file_id is null then
      raise exception 'Falta soporte de propiedad o mandato para vender';
    end if;
    if (select count(*) from app.vehicle_media m where m.vehicle_id = new.id and m.kind = 'foto') < 8 then
      raise exception 'Se requieren al menos 8 fotos para publicar';
    end if;
    new.published_at := coalesce(new.published_at, now());
  end if;
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 5. Políticas por tabla (lo que no aparece aquí queda denegado)
-- ---------------------------------------------------------------------
-- Usuarios: me veo a mí y a mis compañeros de organización.
grant select, update (full_name, phone) on app.users to authenticated;
create policy users_self_or_team on app.users for select to authenticated
  using (id = app.current_user_id()
         or id in (select m.user_id from app.memberships m where m.org_id in (select app.my_org_ids()))
         or app.is_staff());
create policy users_self_update on app.users for update to authenticated
  using (id = app.current_user_id()) with check (id = app.current_user_id());

-- Organizaciones: las mías; editar nombre solo owner/admin. KYC lo cambia staff.
grant select, update (display_name) on app.organizations to authenticated;
create policy orgs_mine on app.organizations for select to authenticated
  using (id in (select app.my_org_ids()) or app.is_staff());
create policy orgs_admin_update on app.organizations for update to authenticated
  using (id in (select app.my_admin_org_ids())) with check (id in (select app.my_admin_org_ids()));

-- Membresías: veo las de mis organizaciones; altas solo por funciones.
grant select, update (role), delete on app.memberships to authenticated;
create policy memberships_read on app.memberships for select to authenticated
  using (org_id in (select app.my_org_ids()) or user_id = app.current_user_id() or app.is_staff());
create policy memberships_admin_update on app.memberships for update to authenticated
  using (org_id in (select app.my_admin_org_ids()) and role <> 'owner')
  with check (org_id in (select app.my_admin_org_ids()) and role <> 'owner');
create policy memberships_admin_delete on app.memberships for delete to authenticated
  using (org_id in (select app.my_admin_org_ids()) and role <> 'owner');

-- Identidad del oferente: la política identity_own ya existe; solo owner/admin escribe.
grant select, insert, update on app.org_identity to authenticated;
drop policy if exists identity_own on app.org_identity;
create policy identity_read on app.org_identity for select to authenticated
  using (org_id in (select app.my_org_ids()) or app.is_staff());
create policy identity_write on app.org_identity for insert to authenticated
  with check (org_id in (select app.my_admin_org_ids()) and verified_at is null);
create policy identity_update on app.org_identity for update to authenticated
  using (org_id in (select app.my_admin_org_ids()) and verified_at is null)
  with check (org_id in (select app.my_admin_org_ids()) and verified_at is null);

-- Documentos legales: lectura abierta (se muestran antes de registrarse).
grant select on app.legal_documents to anon, authenticated;
create policy legal_docs_read on app.legal_documents for select to anon, authenticated using (true);

-- Aceptaciones: leo las mías; se escriben solo desde el servidor (IP confiable).
grant select on app.legal_acceptances to authenticated;
create policy legal_acc_read on app.legal_acceptances for select to authenticated
  using (user_id = app.current_user_id() or org_id in (select app.my_admin_org_ids()) or app.is_staff());

-- Catálogo y festivos: lectura para usuarios autenticados.
grant select on app.catalog_makes, app.catalog_lines, app.catalog_versions, app.holidays_co to authenticated;
create policy cat_makes_read    on app.catalog_makes    for select to authenticated using (true);
create policy cat_lines_read    on app.catalog_lines    for select to authenticated using (true);
create policy cat_versions_read on app.catalog_versions for select to authenticated using (true);
create policy holidays_read     on app.holidays_co      for select to authenticated using (true);

-- Vehículos: solo mi organización (la red va por network_vehicles).
grant select, insert, update, delete on app.vehicles to authenticated;
drop policy if exists veh_own on app.vehicles;
create policy veh_own_read on app.vehicles for select to authenticated
  using (org_id in (select app.my_org_ids()) or app.is_staff());
create policy veh_own_write on app.vehicles for insert to authenticated
  with check (org_id in (select app.my_org_ids()));
create policy veh_own_update on app.vehicles for update to authenticated
  using (org_id in (select app.my_org_ids())) with check (org_id in (select app.my_org_ids()));
create policy veh_own_delete on app.vehicles for delete to authenticated
  using (org_id in (select app.my_admin_org_ids()) and status = 'borrador');

grant select, insert, update, delete on app.vehicle_owner_data to authenticated;

grant select, insert on app.files to authenticated;
create policy files_own on app.files for select to authenticated
  using (org_id in (select app.my_org_ids()) or app.is_staff());
create policy files_insert on app.files for insert to authenticated
  with check (org_id in (select app.my_org_ids()) and uploaded_by = app.current_user_id());

grant select, insert, update, delete on app.vehicle_media to authenticated;
create policy media_own on app.vehicle_media for all to authenticated
  using (exists (select 1 from app.vehicles v where v.id = vehicle_id and v.org_id in (select app.my_org_ids())))
  with check (exists (select 1 from app.vehicles v where v.id = vehicle_id and v.org_id in (select app.my_org_ids())));

grant select on app.verification_providers to authenticated;
create policy vprov_read on app.verification_providers for select to authenticated using (is_active);
grant select on app.verification_requests to authenticated;
create policy vreq_own on app.verification_requests for select to authenticated
  using (org_id in (select app.my_org_ids()) or app.is_staff());
grant select on app.vehicle_legal_facts to authenticated;
create policy facts_own on app.vehicle_legal_facts for select to authenticated
  using (exists (select 1 from app.vehicles v where v.id = vehicle_id and v.org_id in (select app.my_org_ids())));

-- CRM (políticas *_own del esquema base ya filtran por organización)
grant select, insert, update on app.contacts, app.data_consents, app.leads, app.communications to authenticated;
grant select, insert, update, delete on app.contact_channel_authorizations to authenticated;
create policy chan_auth_own on app.contact_channel_authorizations for all to authenticated
  using (exists (select 1 from app.contacts c where c.id = contact_id and c.org_id in (select app.my_org_ids())))
  with check (exists (select 1 from app.contacts c where c.id = contact_id and c.org_id in (select app.my_org_ids())));
grant select, insert on app.share_links to authenticated;
create policy share_own on app.share_links for select to authenticated
  using (shared_by_org in (select app.my_org_ids()));
create policy share_insert on app.share_links for insert to authenticated
  with check (shared_by_org in (select app.my_org_ids()) and shared_by_user = app.current_user_id());
grant select, insert, update on app.lead_activities to authenticated;
create policy lead_act_own on app.lead_activities for all to authenticated
  using (exists (select 1 from app.leads l where l.id = lead_id and l.org_id in (select app.my_org_ids())))
  with check (exists (select 1 from app.leads l where l.id = lead_id and l.org_id in (select app.my_org_ids())));

-- Red
grant select on app.networks, app.network_members to authenticated;
create policy networks_read on app.networks for select to authenticated using (true);
create policy netmem_read on app.network_members for select to authenticated
  using (org_id in (select app.my_network_org_ids()) or org_id in (select app.my_org_ids()) or app.is_staff());
grant select, insert, delete on app.network_requests to authenticated;
create policy netreq_read on app.network_requests for select to authenticated
  using (org_id in (select app.my_network_org_ids()) and expires_at > now());
create policy netreq_insert on app.network_requests for insert to authenticated
  with check (org_id in (select app.my_org_ids()));
create policy netreq_delete on app.network_requests for delete to authenticated
  using (org_id in (select app.my_org_ids()));

grant select, insert, update on app.co_sales to authenticated;
grant select, insert on app.co_sale_events to authenticated;
grant select, insert on app.co_sale_acceptances to authenticated;
create policy cosale_acc_parties on app.co_sale_acceptances for select to authenticated
  using (exists (select 1 from app.co_sales s where s.id = co_sale_id and
         (s.listing_org_id in (select app.my_org_ids()) or s.buyer_org_id in (select app.my_org_ids()))));
create policy cosale_acc_insert on app.co_sale_acceptances for insert to authenticated
  with check (org_id in (select app.my_admin_org_ids()) and user_id = app.current_user_id());

-- La reputación se expone luego por función; la vista materializada no tiene RLS.
revoke all on app.ally_reputation from public, anon, authenticated;

-- Web, reportes, suscripción, auditoría
grant select, insert, update on app.websites to authenticated;
create policy websites_own on app.websites for all to authenticated
  using (org_id in (select app.my_admin_org_ids())) with check (org_id in (select app.my_admin_org_ids()));
grant select on app.subscriptions to authenticated;
create policy subs_own on app.subscriptions for select to authenticated
  using (org_id in (select app.my_admin_org_ids()) or app.is_staff());
create policy abuse_staff on app.abuse_reports for select to authenticated using (app.is_staff());
grant select on app.abuse_reports to authenticated;
create policy audit_staff on app.audit_log for select to authenticated using (app.is_staff());
grant select on app.audit_log to authenticated;
