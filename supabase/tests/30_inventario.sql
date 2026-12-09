-- =====================================================================
-- Sprint 2 · Inventario: roles, archivos de la misma organización,
-- mínimo de fotos y catálogo. Usa los datos de 10_aislamiento.sql.
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

-- Un usuario de solo lectura en A.
insert into auth.users (id, email) values ('a3000000-0000-0000-0000-000000000003', 'a3@a.co');
insert into app.memberships (org_id, user_id, role)
values ('aaaaaaaa-0000-0000-0000-00000000000a', 'a3000000-0000-0000-0000-000000000003', 'solo_lectura');

-- Archivos: uno de B (foto) y varios de A.
insert into app.files (id, org_id, storage_key, mime, purpose) values
 ('f0b00000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-00000000000b', 'org/b/x.webp', 'image/webp', 'foto'),
 ('f0b00000-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-00000000000b', 'org/b/m.pdf', 'application/pdf', 'mandato'),
 ('f0a00000-0000-0000-0000-0000000000aa', 'aaaaaaaa-0000-0000-0000-00000000000a', 'org/a/m.pdf', 'application/pdf', 'mandato');
insert into app.files (id, org_id, storage_key, mime, purpose)
select ('f0a00000-0000-0000-0000-00000000000' || i)::uuid, 'aaaaaaaa-0000-0000-0000-00000000000a', 'org/a/' || i || '.webp', 'image/webp', 'foto'
  from generate_series(1, 9) i;

-- ---------------------------------------------------------------------
-- 1. Solo lectura no escribe
-- ---------------------------------------------------------------------
select tst.act_as('a3000000-0000-0000-0000-000000000003', 'aal1'); set role authenticated;
do $$ declare n int; begin
  assert tst.count('select 1 from app.vehicles') = 1, 'Solo lectura debe ver el inventario';
  update app.vehicles set price_cop = 20000000 where id = '0a000000-0000-0000-0000-0000000000a1';
  get diagnostics n = row_count; assert n = 0, 'Solo lectura editó un vehículo';
end $$;
select tst.must_fail($$insert into app.vehicles (org_id, plate, model_year, vehicle_class, price_cop)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'RRR123', 2020, 'automovil', 10000000)$$, 'solo lectura crea vehículo');
select tst.must_fail($$insert into app.contacts (org_id, full_name, source)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'x', 'web')$$, 'solo lectura crea contacto');
select tst.must_fail($$insert into app.files (org_id, storage_key, mime, uploaded_by)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'k', 'image/webp', 'a3000000-0000-0000-0000-000000000003')$$, 'solo lectura sube archivo');

-- ---------------------------------------------------------------------
-- 2. El asesor crea y edita; no enlaza archivos ajenos
-- ---------------------------------------------------------------------
reset role; select tst.act_as('a2000000-0000-0000-0000-000000000002', 'aal1'); set role authenticated;
insert into app.vehicles (id, org_id, plate, model_year, vehicle_class, price_cop)
values ('0a000000-0000-0000-0000-0000000000a2', 'aaaaaaaa-0000-0000-0000-00000000000a', 'KLM45F', 2021, 'moto', 9000000);
select tst.must_fail($$insert into app.vehicles (org_id, plate, model_year, vehicle_class, price_cop)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'KLM45F', 2021, 'moto', 9000000)$$, 'placa duplicada activa');
select tst.must_fail($$insert into app.vehicles (org_id, plate, model_year, vehicle_class, price_cop)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'XX1234', 2021, 'automovil', 9000000)$$, 'placa con formato inválido');
select tst.must_fail($$insert into app.vehicles (org_id, plate, model_year, vehicle_class, price_cop)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'QWE123', 2021, 'nave', 9000000)$$, 'clase de vehículo inventada');
select tst.must_fail($$insert into app.vehicle_media (vehicle_id, file_id, kind)
  values ('0a000000-0000-0000-0000-0000000000a1', 'f0b00000-0000-0000-0000-000000000001', 'foto')$$, 'enlazar foto de B');
select tst.must_fail($$update app.vehicles set sale_mandate_file_id = 'f0b00000-0000-0000-0000-000000000002'
  where id = '0a000000-0000-0000-0000-0000000000a1'$$, 'enlazar mandato de B');
select tst.must_fail($$update app.vehicles set sale_mandate_file_id = 'f0a00000-0000-0000-0000-000000000001'
  where id = '0a000000-0000-0000-0000-0000000000a1'$$, 'usar una foto como mandato');
select tst.must_fail($$insert into app.vehicle_media (vehicle_id, file_id, kind)
  values ('0a000000-0000-0000-0000-0000000000a1', 'f0a00000-0000-0000-0000-0000000000aa', 'foto')$$, 'usar un mandato como foto');
do $$ begin
  assert tst.count('select 1 from app.files where org_id = ''bbbbbbbb-0000-0000-0000-00000000000b''') = 0, 'A ve archivos de B';
  assert (select app.publish_blockers('0a000000-0000-0000-0000-0000000000a1')) @> array['sin_mandato','menos_de_8_fotos'],
    'publish_blockers no explica lo que falta';
  assert (select app.publish_blockers('0b000000-0000-0000-0000-0000000000b1')) is null, 'publish_blockers revela datos de B';
end $$;

-- Completar requisitos y publicar en red.
update app.vehicles set sale_mandate_file_id = 'f0a00000-0000-0000-0000-0000000000aa' where id = '0a000000-0000-0000-0000-0000000000a1';
insert into app.vehicle_media (vehicle_id, file_id, kind, sort_order)
select '0a000000-0000-0000-0000-0000000000a1', ('f0a00000-0000-0000-0000-00000000000' || i)::uuid, 'foto', i from generate_series(1, 8) i;
update app.vehicles set visibility = 'red' where id = '0a000000-0000-0000-0000-0000000000a1';
do $$ begin
  assert (select cardinality(app.publish_blockers('0a000000-0000-0000-0000-0000000000a1'))) = 0, 'Quedan bloqueos tras completar';
  assert (select published_at is not null from app.vehicles where id = '0a000000-0000-0000-0000-0000000000a1'), 'No marcó published_at';
end $$;
-- Con exactamente 8 fotos y publicado, no se puede borrar una.
select tst.must_fail($$delete from app.vehicle_media where vehicle_id = '0a000000-0000-0000-0000-0000000000a1'
  and file_id = 'f0a00000-0000-0000-0000-000000000001'$$, 'bajar de 8 fotos estando publicado');
-- Con una novena foto, sí se puede borrar una.
insert into app.vehicle_media (vehicle_id, file_id, kind) values ('0a000000-0000-0000-0000-0000000000a1', 'f0a00000-0000-0000-0000-000000000009', 'foto');
delete from app.vehicle_media where file_id = 'f0a00000-0000-0000-0000-000000000009';

-- B ahora ve el carro de A en la red, sin placa.
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.network_vehicles where id = ''0a000000-0000-0000-0000-0000000000a1''') = 1, 'B no ve el carro publicado de A';
  assert tst.count('select 1 from app.vehicle_media where vehicle_id = ''0a000000-0000-0000-0000-0000000000a1''') = 0, 'B lee la tabla de fotos de A';
end $$;

-- ---------------------------------------------------------------------
-- 3. Cambios de estado quedan en auditoría (H-08)
-- ---------------------------------------------------------------------
reset role; select tst.act_as('a2000000-0000-0000-0000-000000000002', 'aal1'); set role authenticated;
update app.vehicles set status = 'separado' where id = '0a000000-0000-0000-0000-0000000000a1';
reset role;
do $$ begin
  assert exists (select 1 from app.audit_log where table_name = 'vehicles' and row_id = '0a000000-0000-0000-0000-0000000000a1'
                 and action = 'UPDATE' and new_data->>'status' = 'separado'
                 and user_id = 'a2000000-0000-0000-0000-000000000002'), 'El cambio de estado no quedó auditado con el usuario';
  assert (select count(*) from app.catalog_makes) = 15, 'Catálogo: deben ser 15 marcas';
  assert not exists (select 1 from app.catalog_lines l where not exists (select 1 from app.catalog_versions v where v.line_id = l.id)),
    'Hay líneas sin versión';
end $$;

\echo '✔ 30_inventario: OK'
