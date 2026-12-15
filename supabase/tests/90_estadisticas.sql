-- =====================================================================
-- Estadísticas del aliado: historial de estados, indicadores y aislamiento.
-- Usa los datos de 10_aislamiento.sql (A, B, C y sus usuarios).
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

-- El backfill desde audit_log ya cubrió los vehículos sembrados en pruebas anteriores.
do $$ begin
  assert (select count(*) from app.vehicle_status_events
           where vehicle_id = '0b000000-0000-0000-0000-0000000000b1' and to_status = 'disponible') >= 1,
         'El disparador no registró el estado inicial';
end $$;

-- Escenario en B (como superusuario, con fechas controladas).
alter table app.vehicles disable trigger vehicle_publish_guard;
insert into app.vehicles (id, org_id, plate, model_year, vehicle_class, price_cop, status) values
 ('0b000000-0000-0000-0000-00000000e001', 'bbbbbbbb-0000-0000-0000-00000000000b', 'EST001', 2020, 'automovil', 50000000, 'disponible'),
 ('0b000000-0000-0000-0000-00000000e002', 'bbbbbbbb-0000-0000-0000-00000000000b', 'EST002', 2020, 'automovil', 40000000, 'disponible'),
 ('0b000000-0000-0000-0000-00000000e003', 'bbbbbbbb-0000-0000-0000-00000000000b', 'EST003', 2020, 'automovil', 30000000, 'disponible');
update app.vehicles set status = 'vendido'  where id = '0b000000-0000-0000-0000-00000000e001';
update app.vehicles set status = 'retirado' where id = '0b000000-0000-0000-0000-00000000e002';
-- Un vendido por error y devuelto a disponible no cuenta como venta.
update app.vehicles set status = 'vendido'    where id = '0b000000-0000-0000-0000-00000000e003';
update app.vehicles set status = 'disponible' where id = '0b000000-0000-0000-0000-00000000e003';
alter table app.vehicles enable trigger vehicle_publish_guard;

-- Fechas: el e001 entró hace 30 días y se vendió hoy (las pruebas, como superusuario,
-- ajustan las fechas sin el bloqueo de solo inserción).
alter table app.vehicle_status_events disable trigger vehicle_status_events_ro;
update app.vehicle_status_events set at = now() - interval '30 days'
 where vehicle_id = '0b000000-0000-0000-0000-00000000e001' and to_status = 'disponible';
update app.vehicle_status_events set at = now() - interval '90 days'
 where vehicle_id = '0b000000-0000-0000-0000-00000000e003' and to_status = 'disponible' and from_status is null;
alter table app.vehicle_status_events enable trigger vehicle_status_events_ro;

-- ---------------------------------------------------------------------
-- 1. El historial es de solo inserción y nadie escribe directo
-- ---------------------------------------------------------------------
select tst.must_fail($$update app.vehicle_status_events set to_status = 'vendido'$$, 'editar historial (superusuario)');
select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$insert into app.vehicle_status_events (vehicle_id, org_id, to_status)
  values (gen_random_uuid(), 'bbbbbbbb-0000-0000-0000-00000000000b', 'vendido')$$, 'insertar evento a mano');

-- ---------------------------------------------------------------------
-- 2. Indicadores de B
-- ---------------------------------------------------------------------
do $$ declare s jsonb; begin
  s := app.org_inventory_stats('bbbbbbbb-0000-0000-0000-00000000000b', current_date - 365, current_date + 1);
  assert (s->>'vendidos')::int = 1, 'vendidos: ' || s::text;
  assert (s->>'retirados')::int = 1, 'retirados: ' || s::text;
  assert (s->>'entradas')::int = 4, 'entradas: ' || s::text;      -- b1 + e001..e003
  assert (s->>'dias_venta_promedio')::numeric between 29.9 and 30.1, 'días promedio: ' || s::text;
  assert (s->>'activos')::int = 2, 'activos: ' || s::text;         -- b1 y e003
  assert (s->>'envejecidos')::int = 1, 'envejecidos: ' || s::text; -- e003
  assert (s->>'valor_publicado_activo')::bigint = 75000000, 'valor: ' || s::text;
  assert jsonb_array_length(s->'por_mes') between 12 and 13, 'meses: ' || s::text;
end $$;

-- Ve solo su propio historial.
do $$ begin
  assert tst.count($q$select 1 from app.vehicle_status_events where org_id <> 'bbbbbbbb-0000-0000-0000-00000000000b'$q$) = 0,
         'B ve historial de otra organización';
end $$;

-- ---------------------------------------------------------------------
-- 3. Aislamiento: A no consulta los indicadores de B (aunque sean aliados en red)
-- ---------------------------------------------------------------------
reset role; select tst.act_as('a2000000-0000-0000-0000-000000000002', 'aal1'); set role authenticated;
select tst.must_fail($$select app.org_inventory_stats('bbbbbbbb-0000-0000-0000-00000000000b', current_date - 30, current_date + 1)$$,
  'A consulta estadísticas de B');
do $$ begin
  assert tst.count('select 1 from app.vehicle_status_events') =
         tst.count($q$select 1 from app.vehicle_status_events where org_id = 'aaaaaaaa-0000-0000-0000-00000000000a'$q$),
         'A ve historial ajeno';
end $$;
select tst.must_fail($$select app.org_inventory_stats('aaaaaaaa-0000-0000-0000-00000000000a', current_date, current_date - 1)$$,
  'periodo invertido');

-- El owner sin MFA no ve las de su propia organización.
reset role; select tst.act_as('a1000000-0000-0000-0000-000000000001', 'aal1'); set role authenticated;
select tst.must_fail($$select app.org_inventory_stats('aaaaaaaa-0000-0000-0000-00000000000a', current_date - 30, current_date + 1)$$,
  'owner sin MFA');

-- Anónimo: nada.
reset role; select tst.act_as(null); set role anon;
select tst.must_fail($$select app.org_inventory_stats('aaaaaaaa-0000-0000-0000-00000000000a', current_date - 30, current_date + 1)$$,
  'anon consulta estadísticas');
select tst.must_fail('select * from app.vehicle_status_events', 'anon lee historial');
reset role;
