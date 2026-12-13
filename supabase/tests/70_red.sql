-- =====================================================================
-- Tarjetas de aliados, fotos de la red y perfil público (Vitrina).
-- Parte del estado de 60_identidad.sql: A suspendida, C verificada fuera de la red.
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

-- Rehabilitar a A (como lo haría una nueva revisión) y dejar su carro en la red.
update app.org_identity set verified_at = now(), rejection_note = null where org_id = 'aaaaaaaa-0000-0000-0000-00000000000a';
update app.organizations set kyc_status = 'verificado' where id = 'aaaaaaaa-0000-0000-0000-00000000000a';
update app.vehicles set visibility = 'red', status = 'disponible' where id = '0a000000-0000-0000-0000-0000000000a1';

select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.network_allies') = 2, 'B debe ver a A y a sí mismo';
  assert tst.count('select 1 from app.network_allies where org_id = ''cccccccc-0000-0000-0000-00000000000c''') = 0, 'B ve a C, que no está en su red';
  assert (select vehicles_count from app.network_allies where org_id = 'aaaaaaaa-0000-0000-0000-00000000000a') = 1, 'Conteo de carros de A';
  assert (select is_mine from app.network_allies where org_id = 'bbbbbbbb-0000-0000-0000-00000000000b'), 'B no se reconoce';
  assert tst.count('select 1 from app.network_vehicle_photos where vehicle_id = ''0a000000-0000-0000-0000-0000000000a1''') = 8, 'B no ve las fotos de red de A';
  assert tst.count($q$select 1 from app.network_photo_file('f0a00000-0000-0000-0000-000000000001')$q$) = 1, 'B no puede abrir la foto de red';
  assert tst.count($q$select 1 from app.network_photo_file('f0a00000-0000-0000-0000-0000000000aa')$q$) = 0, 'B abre el mandato de A';
end $$;

reset role; select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.network_allies where org_id <> ''cccccccc-0000-0000-0000-00000000000c''') = 0, 'C ve aliados de una red ajena';
  assert tst.count($q$select 1 from app.network_photo_file('f0a00000-0000-0000-0000-000000000001')$q$) = 0, 'C abre fotos de una red ajena';
end $$;

-- El carro de A es solo de red: no aparece en la web pero A sí tiene perfil.
reset role; select tst.act_as(null); set role anon;
select tst.must_fail('select * from app.network_allies', 'anon lee aliados');
select tst.must_fail('select * from app.network_vehicle_photos', 'anon lee fotos de red');
do $$ begin
  assert tst.count('select 1 from app.public_orgs') = 3, 'Perfiles públicos: A, B y C verificados';
  assert tst.count('select 1 from app.public_vehicles where org_slug = ''autos-a''') = 0, 'La web muestra un carro solo de red';
end $$;
reset role;

\echo '✔ 70_red: OK'
