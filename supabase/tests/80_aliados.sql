-- =====================================================================
-- Invitar aliados y entrar a la red. Parte del estado de 70_red.sql:
-- A y B activos en la red; C verificada pero fuera de la red.
-- =====================================================================
\set QUIET on
set client_min_messages = warning;
create temp table _tok (t text);
grant all on _tok to authenticated, anon;

-- 1. B invita. Sin MFA no puede; un asesor tampoco.
select tst.act_as('b1000000-0000-0000-0000-000000000001', 'aal1'); set role authenticated;
select tst.must_fail($$select app.create_ally_invitation('bbbbbbbb-0000-0000-0000-00000000000b', 'x')$$, 'invitar sin MFA');
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$select app.create_ally_invitation('aaaaaaaa-0000-0000-0000-00000000000a', 'x')$$, 'invitar en nombre de otra org');
insert into _tok select app.create_ally_invitation('bbbbbbbb-0000-0000-0000-00000000000b', '  Caro, Motor C  ');
do $$ begin
  assert (select label from app.ally_invitations) = 'Caro, Motor C', 'La etiqueta no se limpió';
  assert tst.count('select 1 from app.ally_invitations') = 1, 'B no ve su invitación';
end $$;
select tst.must_fail('select token_sha256 from app.ally_invitations', 'leer el hash del token');

-- A no ve las invitaciones de B.
reset role; select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin assert tst.count('select 1 from app.ally_invitations') = 0, 'A ve invitaciones de B'; end $$;

-- 2. Cualquiera con el enlace ve solo quién invita.
reset role; select tst.act_as(null); set role anon;
do $$ begin
  assert (select inviter_name from app.ally_invitation_preview((select t from _tok))) = 'Carros B', 'Vista previa sin nombre';
  assert (select valid from app.ally_invitation_preview((select t from _tok))), 'Invitación inválida';
  assert tst.count($q$select 1 from app.ally_invitation_preview('nada')$q$) = 0, 'Token falso con vista previa';
end $$;
select tst.must_fail($$select app.request_network_join('cccccccc-0000-0000-0000-00000000000c', null)$$, 'anon pide ingreso');

-- 3. C pide ingreso: sin contrato de red aceptado, no.
reset role; select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$select app.request_network_join('cccccccc-0000-0000-0000-00000000000c', null)$$, 'pedir ingreso sin contrato');
reset role;
select app.record_legal_acceptance('c1000000-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-00000000000c',
  array(select id from app.current_legal_documents), '181.50.1.1', 'prueba');
select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$select app.request_network_join('bbbbbbbb-0000-0000-0000-00000000000b', null)$$, 'pedir ingreso por otra org');
do $$ begin
  assert app.request_network_join('cccccccc-0000-0000-0000-00000000000c', (select t from _tok)) = 'pendiente', 'No quedó pendiente';
  assert app.request_network_join('cccccccc-0000-0000-0000-00000000000c', null) = 'pendiente', 'Repetir cambia el estado';
  assert (select status from app.my_network_status('cccccccc-0000-0000-0000-00000000000c')) = 'pendiente', 'Estado propio';
  assert tst.count('select 1 from app.network_allies where org_id <> ''cccccccc-0000-0000-0000-00000000000c''') = 0, 'Pendiente ya ve la red';
end $$;
select tst.must_fail($$update app.network_members set status = 'activo'$$, 'activarse a sí mismo');

-- El token quedó usado y apunta a C.
reset role; select tst.act_as(null); set role anon;
do $$ begin assert not (select valid from app.ally_invitation_preview((select t from _tok))), 'El token sigue vigente'; end $$;
reset role;
do $$ begin
  assert (select accepted_org_id from app.ally_invitations) = 'cccccccc-0000-0000-0000-00000000000c', 'No quedó quién aceptó';
  assert (select invited_by_org from app.network_members where org_id = 'cccccccc-0000-0000-0000-00000000000c') = 'bbbbbbbb-0000-0000-0000-00000000000b', 'Sin referido';
end $$;

-- 4. Staff aprueba (con MFA). Un aliado no puede.
select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$select app.staff_review_network('cccccccc-0000-0000-0000-00000000000c', true)$$, 'aliado aprueba ingreso');
select tst.must_fail($$select * from app.staff_network_queue()$$, 'aliado ve la cola de staff');
reset role; select tst.act_as('e1000000-0000-0000-0000-000000000001', 'aal1'); set role authenticated;
select tst.must_fail($$select app.staff_review_network('cccccccc-0000-0000-0000-00000000000c', true)$$, 'staff sin MFA aprueba');
reset role; select tst.act_as('e1000000-0000-0000-0000-000000000001', 'aal2'); set role authenticated;
do $$ begin
  assert (select invited_by from app.staff_network_queue() where org_id = 'cccccccc-0000-0000-0000-00000000000c') = 'Carros B', 'Cola sin referido';
end $$;
select app.staff_review_network('cccccccc-0000-0000-0000-00000000000c', true);

reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.network_allies where org_id = ''cccccccc-0000-0000-0000-00000000000c''') = 1, 'B no ve a C tras aprobar';
end $$;

-- 5. Revocar: solo invitaciones abiertas y propias.
insert into _tok select app.create_ally_invitation('bbbbbbbb-0000-0000-0000-00000000000b', null);
do $$ declare v uuid; begin
  select id into v from app.ally_invitations where accepted_at is null;
  perform app.revoke_ally_invitation(v);
  assert (select revoked_at is not null from app.ally_invitations where id = v), 'No se revocó';
end $$;
reset role; select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$select app.revoke_ally_invitation((select id from app.ally_invitations limit 1))$$, 'revocar ajena');
reset role;

\echo '✔ 80_aliados: OK'
