-- =====================================================================
-- Pruebas de aislamiento entre organizaciones (RNF-01) y de la red.
-- Si cualquier aserción falla, psql termina con error y el CI se detiene.
--
-- Actores:
--   A1 owner de A · A2 asesor de A · B1 owner de B · C1 owner de C · S staff
--   A y B están en la misma red activa; C no.
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

create schema tst;
grant usage on schema tst to authenticated, anon, service_role;

-- Simula la sesión de Supabase: usuario (sub) y nivel de autenticación (aal).
create function tst.act_as(p_user uuid, p_aal text default 'aal2') returns void
language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'aal', p_aal, 'role', 'authenticated')::text, false);
$$;
-- Ejecuta SQL y exige que falle (por RLS, permisos o regla de negocio).
create function tst.must_fail(p_sql text, p_label text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return;
  end;
  raise exception 'DEBIÓ FALLAR: %', p_label;
end $$;
create function tst.count(p_sql text) returns bigint
language plpgsql as $$ declare n bigint; begin execute 'select count(*) from (' || p_sql || ') x' into n; return n; end $$;
grant execute on all functions in schema tst to authenticated, anon, service_role;

-- ---------------------------------------------------------------------
-- Datos de prueba (como superusuario)
-- ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
 ('a1000000-0000-0000-0000-000000000001', 'a1@a.co', '{"full_name":"Ana Uno"}'),
 ('a2000000-0000-0000-0000-000000000002', 'a2@a.co', '{"full_name":"Andrés Dos"}'),
 ('b1000000-0000-0000-0000-000000000001', 'b1@b.co', '{"full_name":"Beto Uno"}'),
 ('c1000000-0000-0000-0000-000000000001', 'c1@c.co', '{"full_name":"Caro Uno"}'),
 ('d1000000-0000-0000-0000-000000000001', 'nuevo@d.co', '{}'),
 ('e1000000-0000-0000-0000-000000000001', 'staff@plataforma.co', '{"full_name":"Staff"}');
update app.users set is_platform_staff = true where id = 'e1000000-0000-0000-0000-000000000001';

insert into app.organizations (id, kind, display_name, slug, kyc_status) values
 ('aaaaaaaa-0000-0000-0000-00000000000a', 'compraventa',  'Autos A', 'autos-a', 'verificado'),
 ('bbbbbbbb-0000-0000-0000-00000000000b', 'comisionista', 'Carros B', 'carros-b', 'verificado'),
 ('cccccccc-0000-0000-0000-00000000000c', 'compraventa',  'Motor C', 'motor-c', 'pendiente');
insert into app.memberships (org_id, user_id, role) values
 ('aaaaaaaa-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000001', 'owner'),
 ('aaaaaaaa-0000-0000-0000-00000000000a', 'a2000000-0000-0000-0000-000000000002', 'asesor'),
 ('bbbbbbbb-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-000000000001', 'owner'),
 ('cccccccc-0000-0000-0000-00000000000c', 'c1000000-0000-0000-0000-000000000001', 'owner');
insert into app.org_identity (org_id, legal_name, doc_type, doc_number, address, city_code, phone, email, verified_at) values
 ('aaaaaaaa-0000-0000-0000-00000000000a', 'Autos A SAS', 'NIT', '9000000011', 'Cra 14 # 1-1', '63001', '+573000000001', 'a@a.co', now()),
 ('bbbbbbbb-0000-0000-0000-00000000000b', 'Beto Pérez',  'CC',  '1000000001', 'Cl 20 # 2-2', '63001', '+573000000002', 'b@b.co', now());

insert into app.network_members (network_id, org_id, status, joined_at)
select id, o, 'activo', now() from app.networks,
  unnest(array['aaaaaaaa-0000-0000-0000-00000000000a','bbbbbbbb-0000-0000-0000-00000000000b']::uuid[]) o;

-- Vehículos: B publica uno en la red; A tiene uno privado; C uno en red (fuera de la red de A).
alter table app.vehicles disable trigger vehicle_publish_guard;
insert into app.vehicles (id, org_id, plate, vin, engine_number, model_year, vehicle_class, price_cop, status, visibility) values
 ('0b000000-0000-0000-0000-0000000000b1', 'bbbbbbbb-0000-0000-0000-00000000000b', 'BBB123', '9BWZZZ377VT004251', 'MOTORB1', 2019, 'automovil', 45000000, 'disponible', 'red'),
 ('0a000000-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-00000000000a', 'AAA111', '9BWZZZ377VT000001', 'MOTORA1', 2020, 'camioneta', 80000000, 'disponible', 'privada'),
 ('0c000000-0000-0000-0000-0000000000c1', 'cccccccc-0000-0000-0000-00000000000c', 'CCC999', '9BWZZZ377VT009999', 'MOTORC1', 2018, 'automovil', 30000000, 'disponible', 'red');
alter table app.vehicles enable trigger vehicle_publish_guard;

insert into app.contacts (id, org_id, full_name, phone_e164, source) values
 ('0b000000-0000-0000-0000-00000000c0b1', 'bbbbbbbb-0000-0000-0000-00000000000b', 'Cliente de B', '+573110000000', 'whatsapp');

-- ---------------------------------------------------------------------
-- 1. Visitante anónimo: no lee tablas internas
-- ---------------------------------------------------------------------
reset role; select tst.act_as(null); set role anon;
select tst.must_fail('select * from app.vehicles', 'anon lee vehicles');
select tst.must_fail('select * from app.contacts', 'anon lee contacts');
select tst.must_fail('select * from app.organizations', 'anon lee organizations');
select tst.must_fail('select * from app.network_vehicles', 'anon lee la red');
select tst.must_fail('select * from app.org_invitations', 'anon lee invitaciones');
select tst.must_fail('select app.create_organization(''compraventa'',''X'',''xxx'',''Nombre X'',''+573001112233'')', 'anon crea organización');

-- ---------------------------------------------------------------------
-- 2. Owner de A con MFA: ve solo lo suyo
-- ---------------------------------------------------------------------
reset role; select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.vehicles') = 1, 'A debe ver solo su vehículo';
  assert tst.count('select 1 from app.vehicles where org_id <> ''aaaaaaaa-0000-0000-0000-00000000000a''') = 0, 'A ve vehículos ajenos en la tabla';
  assert tst.count('select 1 from app.contacts') = 0, 'A ve contactos de B';
  assert tst.count('select 1 from app.organizations') = 1, 'A ve organizaciones ajenas';
  assert tst.count('select 1 from app.org_identity') = 1, 'A ve identidad (KYC) ajena';
  assert tst.count('select 1 from app.memberships') = 2, 'A ve membresías ajenas';
  assert tst.count('select 1 from app.users') = 2, 'A ve usuarios que no son de su equipo';
  assert tst.count('select 1 from app.audit_log') = 0, 'A lee la bitácora de auditoría';
end $$;

-- Escritura cruzada: crear o modificar en B debe fallar o no afectar filas.
select tst.must_fail($$insert into app.vehicles (org_id, plate, model_year, vehicle_class, price_cop)
  values ('bbbbbbbb-0000-0000-0000-00000000000b', 'XYZ123', 2020, 'automovil', 10000000)$$, 'A crea vehículo en B');
select tst.must_fail($$insert into app.contacts (org_id, full_name, source)
  values ('bbbbbbbb-0000-0000-0000-00000000000b', 'x', 'web')$$, 'A crea contacto en B');
do $$ declare n int; begin
  update app.vehicles set price_cop = 1 where id = '0b000000-0000-0000-0000-0000000000b1';
  get diagnostics n = row_count; assert n = 0, 'A modificó un vehículo de B';
  update app.organizations set display_name = 'hack' where id = 'bbbbbbbb-0000-0000-0000-00000000000b';
  get diagnostics n = row_count; assert n = 0, 'A renombró la organización B';
  delete from app.memberships where org_id = 'bbbbbbbb-0000-0000-0000-00000000000b';
  get diagnostics n = row_count; assert n = 0, 'A borró membresías de B';
end $$;
-- Mover mi vehículo a otra organización tampoco.
select tst.must_fail($$update app.vehicles set org_id = 'bbbbbbbb-0000-0000-0000-00000000000b'
  where id = '0a000000-0000-0000-0000-0000000000a1'$$, 'A mueve su vehículo a B');
-- KYC: no puede auto-verificarse.
select tst.must_fail($$update app.organizations set kyc_status = 'verificado' where id = 'aaaaaaaa-0000-0000-0000-00000000000a'$$, 'A se auto-verifica KYC');
select tst.must_fail($$update app.users set is_platform_staff = true where id = 'a1000000-0000-0000-0000-000000000001'$$, 'A se vuelve staff');
-- Aceptación legal: no puede escribirse desde el cliente (la IP sería falsificable).
select tst.must_fail($$select app.record_legal_acceptance('a1000000-0000-0000-0000-000000000001',
  'aaaaaaaa-0000-0000-0000-00000000000a', array[]::uuid[], '1.1.1.1', 'x')$$, 'cliente registra aceptación legal');
select tst.must_fail($$insert into app.legal_acceptances (document_id, org_id, user_id)
  select id, 'aaaaaaaa-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000001' from app.legal_documents limit 1$$, 'insert directo de aceptación');

-- ---------------------------------------------------------------------
-- 3. Red: A ve el carro de B, pero SIN placa completa, VIN ni motor
-- ---------------------------------------------------------------------
do $$ begin
  assert tst.count('select 1 from app.network_vehicles where id = ''0b000000-0000-0000-0000-0000000000b1''') = 1, 'A no ve el carro de red de B';
  assert tst.count('select 1 from app.network_vehicles where org_id = ''cccccccc-0000-0000-0000-00000000000c''') = 0, 'A ve carros de C, que no está en su red';
  assert tst.count('select 1 from app.network_vehicles where id = ''0a000000-0000-0000-0000-0000000000a1''') = 0, 'La red muestra un vehículo privado';
  assert (select plate_last_char from app.network_vehicles where id = '0b000000-0000-0000-0000-0000000000b1') = '3', 'Falta el último dígito (pico y placa)';
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from information_schema.columns where table_schema = 'app' and table_name = 'network_vehicles'
                     and column_name in ('plate','vin','engine_number','sale_mandate_file_id','responsible_user_id')),
         'La vista de red expone columnas privadas';
  assert not exists (select 1 from information_schema.columns where table_schema = 'app' and table_name = 'public_vehicles'
                     and column_name in ('plate','vin','engine_number','sale_mandate_file_id')),
         'La vista pública expone columnas privadas';
  assert not exists (select 1 from pg_policies where schemaname = 'app' and tablename = 'vehicles' and policyname = 'veh_network'),
         'Volvió la política veh_network que filtraba placa y VIN';
  -- Ninguna tabla de app sin RLS.
  assert not exists (select 1 from pg_tables where schemaname = 'app' and not rowsecurity),
         'Hay tablas en app sin RLS: ' || (select string_agg(tablename, ', ') from pg_tables where schemaname = 'app' and not rowsecurity);
end $$;

-- C no está en la red: no ve nada de A ni de B.
select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.network_vehicles where org_id <> ''cccccccc-0000-0000-0000-00000000000c''') = 0, 'C ve la red de A y B';
end $$;

-- ---------------------------------------------------------------------
-- 4. MFA en la base: owner sin aal2 no ve su organización
-- ---------------------------------------------------------------------
reset role; select tst.act_as('a1000000-0000-0000-0000-000000000001', 'aal1'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.vehicles') = 0, 'Owner sin MFA ve vehículos';
  assert tst.count('select 1 from app.organizations') = 0, 'Owner sin MFA ve su organización';
  assert (select needs_mfa from app.my_memberships() limit 1), 'my_memberships no avisa que falta MFA';
end $$;
-- El asesor no necesita MFA para su rol.
reset role; select tst.act_as('a2000000-0000-0000-0000-000000000002', 'aal1'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.vehicles') = 1, 'Asesor no ve el inventario de su organización';
  assert tst.count('select 1 from app.org_invitations') = 0, 'Asesor ve invitaciones';
end $$;
select tst.must_fail($$select app.create_invitation('aaaaaaaa-0000-0000-0000-00000000000a', 'x@x.co', 'asesor')$$, 'asesor invita');
do $$ declare n int; begin
  update app.organizations set display_name = 'x' where id = 'aaaaaaaa-0000-0000-0000-00000000000a';
  get diagnostics n = row_count; assert n = 0, 'Asesor edita la organización';
end $$;
-- Staff sin MFA no es staff.
reset role; select tst.act_as('e1000000-0000-0000-0000-000000000001', 'aal1'); set role authenticated;
do $$ begin
  assert not app.is_staff(), 'Staff sin MFA tiene privilegios';
  assert tst.count('select 1 from app.org_identity') = 0, 'Staff sin MFA ve KYC';
end $$;
reset role; select tst.act_as('e1000000-0000-0000-0000-000000000001', 'aal2'); set role authenticated;
do $$ begin
  assert app.is_staff(), 'Staff con MFA no es staff';
  assert tst.count('select 1 from app.org_identity') = 2, 'Staff con MFA no ve KYC';
end $$;

-- ---------------------------------------------------------------------
-- 5. Guardia de publicación (art. 53): C no verificado no publica
-- ---------------------------------------------------------------------
reset role; select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$insert into app.vehicles (org_id, plate, model_year, vehicle_class, price_cop, status, visibility)
  values ('cccccccc-0000-0000-0000-00000000000c', 'CCC111', 2020, 'automovil', 10000000, 'disponible', 'publica')$$, 'C sin KYC publica');
select tst.must_fail($$insert into app.vehicles (org_id, plate, model_year, vehicle_class, price_cop, status, visibility)
  values ('cccccccc-0000-0000-0000-00000000000c', 'CCC112', 2020, 'automovil', 10000000, 'separado', 'red')$$, 'C sin KYC publica como separado');
-- A verificado, pero sin mandato ni 8 fotos, tampoco.
reset role; select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$update app.vehicles set visibility = 'red' where id = '0a000000-0000-0000-0000-0000000000a1'$$, 'A publica sin mandato ni fotos');

reset role;
\echo '✔ 10_aislamiento: OK'
