-- =====================================================================
-- Sprint 3 · Ficha pública y enlaces (H-10, H-11). Usa los datos de
-- 10_aislamiento.sql y 30_inventario.sql (vehículo a1 de A con 8 fotos).
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

-- A publica su carro en la web.
select tst.act_as('a2000000-0000-0000-0000-000000000002', 'aal1'); set role authenticated;
update app.vehicles set visibility = 'publica' where id = '0a000000-0000-0000-0000-0000000000a1';
-- Insertar enlaces directo ya no se permite (antes aceptaba cualquier vehicle_id).
select tst.must_fail($$insert into app.share_links (code, vehicle_id, shared_by_org, shared_by_user, mode)
  values ('XXXX', '0b000000-0000-0000-0000-0000000000b1', 'aaaaaaaa-0000-0000-0000-00000000000a',
          'a2000000-0000-0000-0000-000000000002', 'en_blanco')$$, 'insertar enlace directo');
select tst.must_fail($$select app.create_share_link('aaaaaaaa-0000-0000-0000-00000000000a', '0b000000-0000-0000-0000-0000000000b1', 'en_blanco')$$,
  'compartir un carro que no es público');
select tst.must_fail($$select app.create_share_link('bbbbbbbb-0000-0000-0000-00000000000b', '0a000000-0000-0000-0000-0000000000a1', 'en_blanco')$$,
  'compartir a nombre de otra organización');
select tst.must_fail($$select app.create_share_link('aaaaaaaa-0000-0000-0000-00000000000a', '0a000000-0000-0000-0000-0000000000a1', 'otro')$$,
  'modo inventado');
create temp table codes (k text primary key, code text);
grant all on codes to authenticated, anon;
insert into codes values ('a_blanco', app.create_share_link('aaaaaaaa-0000-0000-0000-00000000000a', '0a000000-0000-0000-0000-0000000000a1', 'en_blanco'));
do $$ begin
  assert (select code from codes where k = 'a_blanco') ~ '^[2-9A-HJKMNP-Z]{8}$', 'Código con formato inesperado';
  assert app.create_share_link('aaaaaaaa-0000-0000-0000-00000000000a', '0a000000-0000-0000-0000-0000000000a1', 'en_blanco')
         = (select code from codes where k = 'a_blanco'), 'No reutiliza el enlace existente';
end $$;

-- B (aliado de la red, verificado) comparte el carro de A con su marca.
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$select app.create_share_link('bbbbbbbb-0000-0000-0000-00000000000b', '0a000000-0000-0000-0000-0000000000a1', 'en_blanco')$$,
  'compartir en blanco un carro de la red');
insert into codes values ('b_marca', app.create_share_link('bbbbbbbb-0000-0000-0000-00000000000b', '0a000000-0000-0000-0000-0000000000a1', 'con_marca'));
do $$ begin
  assert tst.count('select 1 from app.share_links') = 1, 'B ve enlaces de A';
end $$;

-- Visitante anónimo.
reset role; select tst.act_as(null); set role anon;
select tst.must_fail('select * from app.share_links', 'anon lee share_links');
select tst.must_fail($$select app.create_share_link('aaaaaaaa-0000-0000-0000-00000000000a', '0a000000-0000-0000-0000-0000000000a1', 'en_blanco')$$,
  'anon crea enlace');
do $$ declare r record; begin
  assert tst.count('select 1 from app.public_vehicles') = 1, 'La web no muestra el carro público';
  assert (select seller_name from app.public_vehicles) = 'Autos A SAS', 'Falta el vendedor (art. 53)';
  assert (select seller_doc_number from app.public_vehicles) = '9000000011', 'Falta el NIT del vendedor';
  assert tst.count('select 1 from app.public_vehicle_photos') = 8, 'Faltan fotos públicas';
  assert tst.count($q$select 1 from app.public_photo_file('f0a00000-0000-0000-0000-000000000001')$q$) = 1, 'No sirve la foto pública';
  assert tst.count($q$select 1 from app.public_photo_file('f0a00000-0000-0000-0000-0000000000aa')$q$) = 0, 'Sirve el mandato al público';
  assert tst.count($q$select 1 from app.public_photo_file('f0b00000-0000-0000-0000-000000000001')$q$) = 0, 'Sirve una foto no publicada';

  select * into r from app.resolve_share_link((select code from codes where k = 'a_blanco'));
  assert r.vehicle_id = '0a000000-0000-0000-0000-0000000000a1' and r.sharer_name is null and r.sharer_phone is null,
    'En blanco no debe mostrar a quien comparte';
  select * into r from app.resolve_share_link(lower((select code from codes where k = 'b_marca')));
  assert r.sharer_name = 'Carros B' and r.sharer_phone = '+573000000002', 'Con marca debe mostrar a quien comparte';
  assert tst.count($q$select 1 from app.resolve_share_link('NOEXISTE')$q$) = 0, 'Resuelve un código inexistente';

  perform app.register_share_click((select code from codes where k = 'a_blanco'));
end $$;
reset role;
do $$ begin
  assert (select clicks from app.share_links where code = (select code from codes where k = 'a_blanco')) = 1, 'No contó la apertura';
end $$;

-- Si el carro deja de ser público, el enlace y las fotos dejan de responder.
select tst.act_as('a2000000-0000-0000-0000-000000000002', 'aal1'); set role authenticated;
update app.vehicles set visibility = 'red' where id = '0a000000-0000-0000-0000-0000000000a1';
reset role; select tst.act_as(null); set role anon;
do $$ begin
  assert tst.count($q$select 1 from app.resolve_share_link((select code from codes where k = 'a_blanco'))$q$) = 0, 'Enlace vivo de un carro retirado de la web';
  assert tst.count($q$select 1 from app.public_photo_file('f0a00000-0000-0000-0000-000000000001')$q$) = 0, 'Foto pública de un carro retirado';
  assert tst.count('select 1 from app.public_vehicles') = 0, 'La web muestra un carro que ya no es público';
end $$;
reset role;

\echo '✔ 50_ficha: OK'
