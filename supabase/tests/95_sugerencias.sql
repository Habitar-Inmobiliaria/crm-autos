-- Sugerencias de funcionalidad: aislamiento y revisión de staff.
\set QUIET on
set client_min_messages = warning;

-- Un asesor sin MFA puede sugerir en su organización.
select tst.act_as('a2000000-0000-0000-0000-000000000002', 'aal1'); set role authenticated;
insert into app.feature_suggestions (org_id, category, title, body)
values ('aaaaaaaa-0000-0000-0000-00000000000a', 'red', '  Alertas de carros nuevos  ', 'Que me avise cuando un aliado suba una camioneta');
select tst.must_fail($$insert into app.feature_suggestions (org_id, category, title, body)
  values ('bbbbbbbb-0000-0000-0000-00000000000b', 'red', 'Idea ajena', 'Sugerir en nombre de otra organización')$$, 'sugerir por otra org');
select tst.must_fail($$insert into app.feature_suggestions (org_id, user_id, category, title, body)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-000000000001', 'red', 'Suplantar', 'Sugerir a nombre de otra persona')$$, 'sugerir como otro usuario');
select tst.must_fail($$update app.feature_suggestions set status = 'hecha'$$, 'el aliado cambia el estado');
do $$ begin
  assert (select title from app.feature_suggestions) = 'Alertas de carros nuevos', 'No se limpió el título';
end $$;

-- B no ve las sugerencias de A.
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin assert tst.count('select 1 from app.feature_suggestions') = 0, 'B ve sugerencias de A'; end $$;
select tst.must_fail($$select app.staff_update_suggestion((select id from app.feature_suggestions limit 1), 'hecha')$$, 'aliado actúa como staff');

-- Staff con MFA las ve todas y responde.
reset role; select tst.act_as('e1000000-0000-0000-0000-000000000001', 'aal2'); set role authenticated;
do $$ begin assert tst.count('select 1 from app.feature_suggestions') = 1, 'Staff no ve la sugerencia'; end $$;
select app.staff_update_suggestion((select id from app.feature_suggestions limit 1), 'planeada', 'La haremos en enero');
select tst.must_fail($$select app.staff_update_suggestion((select id from app.feature_suggestions limit 1), 'inventada')$$, 'estado inválido');
reset role;
do $$ begin
  assert (select status = 'planeada' and staff_note = 'La haremos en enero' from app.feature_suggestions), 'No quedó la respuesta';
end $$;

\echo '✔ 95_sugerencias: OK'
