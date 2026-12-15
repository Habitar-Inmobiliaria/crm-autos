-- =====================================================================
-- Coincidencias con aliados. Parte del estado de 80_leads.sql:
-- A tiene una camioneta 2020 de $80M en la red; B un automóvil 2019 de $45M
-- en la red; C (misma red desde 80_aliados) un automóvil 2018 de $30M;
-- F (otra red, creada en 80_leads) una camioneta 2021 de $70M.
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
insert into tst.ids values ('lead2', app.create_lead('bbbbbbbb-0000-0000-0000-00000000000b', 'Mario', '+573002223344', 'whatsapp'));
select tst.must_fail($$select app.publish_lead_request((select v from tst.ids where k = 'lead2'))$$, 'pedido de un lead que no está buscando');
update app.leads set stage = 'buscando', next_action_at = now() + interval '2 days',
       wants = '{"tipo":"camioneta","precio_max":78000000,"notas":"Se llama Mario y vive en La Castellana"}'
 where id = (select v from tst.ids where k = 'lead2');
do $$
declare l uuid := (select v from tst.ids where k = 'lead2');
begin
  assert tst.count(format('select 1 from app.lead_matches(%L)', l)) = 1, 'Debía calzar solo la camioneta de A (precio dentro del 5 %), nunca la de F';
  assert (select org_id from app.lead_matches(l)) = 'aaaaaaaa-0000-0000-0000-00000000000a', 'Coincidencia equivocada';
  assert (select matches from app.lead_match_counts('bbbbbbbb-0000-0000-0000-00000000000b') where lead_id = l) = 1, 'Conteo del tablero';
end $$;

-- Un automóvil: calza el propio de B (sin duplicarse) y el de C.
update app.leads set wants = '{"tipo":"automovil"}' where id = (select v from tst.ids where k = 'lead2');
do $$
declare l uuid := (select v from tst.ids where k = 'lead2');
begin
  assert tst.count(format('select 1 from app.lead_matches(%L)', l)) = 2, 'Debían calzar el carro propio de B y el de C';
  assert tst.count(format('select 1 from app.lead_matches(%L) where is_own', l)) = 1, 'El carro propio debía salir una sola vez y como propio';
end $$;

update app.leads set wants = '{"tipo":"camioneta","anio_min":2019,"notas":"Se llama Mario"}' where id = (select v from tst.ids where k = 'lead2');
insert into tst.ids values ('req', app.publish_lead_request((select v from tst.ids where k = 'lead2')));
do $$ begin
  assert (select v from tst.ids where k = 'req') = app.publish_lead_request((select v from tst.ids where k = 'lead2')), 'Duplicó el pedido';
  assert not (select criteria ? 'notas' from app.network_requests where id = (select v from tst.ids where k = 'req')), 'Las notas salieron a la red';
  assert (select summary from app.network_requests where id = (select v from tst.ids where k = 'req')) not like '%Mario%', 'Datos del cliente en el resumen';
end $$;

-- A ve el pedido porque calza con su camioneta, pero no ve el lead.
reset role; select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count($q$select 1 from app.request_matches_for_me('aaaaaaaa-0000-0000-0000-00000000000a')$q$) = 1, 'A no ve el pedido que calza';
  assert (select requester_name from app.request_matches_for_me('aaaaaaaa-0000-0000-0000-00000000000a')) = 'Carros B', 'No identifica a quien pide';
  assert tst.count($q$select 1 from app.lead_matches((select v from tst.ids where k = 'lead2'))$q$) = 0, 'A consulta coincidencias de un lead de B';
  assert tst.count($q$select 1 from app.request_matches_for_me('bbbbbbbb-0000-0000-0000-00000000000b')$q$) = 0, 'A consulta como si fuera B';
end $$;
select app.mark_request_viewed((select v from tst.ids where k = 'req'), 'aaaaaaaa-0000-0000-0000-00000000000a');
select app.mark_request_viewed((select v from tst.ids where k = 'req'), 'aaaaaaaa-0000-0000-0000-00000000000a');
select tst.must_fail($$select app.mark_request_viewed((select v from tst.ids where k = 'req'), 'bbbbbbbb-0000-0000-0000-00000000000b')$$,
  'A marca vistas a nombre de B');

-- F (otra red) no ve nada aunque su camioneta calce.
reset role; select tst.act_as('f1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count($q$select 1 from app.request_matches_for_me('ffffffff-0000-0000-0000-00000000000f')$q$) = 0, 'F ve pedidos de otra red';
end $$;
select tst.must_fail($$select app.mark_request_viewed((select v from tst.ids where k = 'req'), 'ffffffff-0000-0000-0000-00000000000f')$$,
  'F abre pedidos de otra red');

-- B ve quién abrió su pedido.
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert (select viewer_name from app.lead_request_views where request_id = (select v from tst.ids where k = 'req')) = 'Autos A',
    'B no ve que A abrió su pedido';
  assert tst.count('select 1 from app.network_request_views') = 1, 'Vista duplicada';
end $$;
reset role;

\echo '✔ 90_coincidencias: OK'
