-- =====================================================================
-- H-01 (registro e invitaciones) y H-03 (aceptación legal)
-- Usa los datos creados en 10_aislamiento.sql.
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

-- ---------------------------------------------------------------------
-- 1. Crear organización
-- ---------------------------------------------------------------------
select tst.act_as('d1000000-0000-0000-0000-000000000001', 'aal1'); set role authenticated;
select tst.must_fail($$select app.create_organization('compraventa','Nuevo','www','Daniel Nuevo','+573001112233')$$, 'slug reservado');
select tst.must_fail($$select app.create_organization('compraventa','Nuevo','Mal Slug','Daniel Nuevo','+573001112233')$$, 'slug inválido');
select tst.must_fail($$select app.create_organization('compraventa','Nuevo','autos-a','Daniel Nuevo','+573001112233')$$, 'slug duplicado');
select tst.must_fail($$select app.create_organization('compraventa','Nuevo','nuevo-d','Daniel Nuevo','3001112233')$$, 'celular sin +57');
select tst.must_fail($$select app.create_organization('plataforma','Nuevo','nuevo-d','Daniel Nuevo','+573001112233')$$, 'tipo plataforma');
select app.create_organization('compraventa', 'Nuevo D', 'Nuevo-D', 'Daniel Nuevo', '+57 3001112233');
do $$ begin
  assert (select count(*) from app.my_memberships() where org_slug = 'nuevo-d' and role = 'owner' and needs_mfa) = 1,
    'El creador no quedó como owner pendiente de MFA';
end $$;
reset role;
do $$ begin
  assert (select full_name from app.users where id = 'd1000000-0000-0000-0000-000000000001') = 'Daniel Nuevo', 'No guardó el nombre';
  assert (select phone from app.users where id = 'd1000000-0000-0000-0000-000000000001') = '+573001112233', 'No normalizó el celular';
  assert (select kyc_status from app.organizations where slug = 'nuevo-d') = 'pendiente', 'La organización nueva debe nacer sin KYC';
end $$;

-- ---------------------------------------------------------------------
-- 2. Invitaciones
-- ---------------------------------------------------------------------
-- A compra cupos adicionales para que caben las invitaciones de esta prueba
-- (el límite de cupos se prueba en 97_cobro.sql).
reset role;
update app.org_billing set extra_seats = 10 where org_id = 'aaaaaaaa-0000-0000-0000-00000000000a';
create temp table tok (name text primary key, token text);
grant all on tok to authenticated;

-- Owner sin MFA no invita.
select tst.act_as('a1000000-0000-0000-0000-000000000001', 'aal1'); set role authenticated;
select tst.must_fail($$select app.create_invitation('aaaaaaaa-0000-0000-0000-00000000000a', 'nuevo@d.co', 'asesor')$$, 'owner sin MFA invita');
-- Owner con MFA sí; no puede invitar a otra org ni como owner.
reset role; select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$select app.create_invitation('bbbbbbbb-0000-0000-0000-00000000000b', 'nuevo@d.co', 'asesor')$$, 'A invita en B');
select tst.must_fail($$select app.create_invitation('aaaaaaaa-0000-0000-0000-00000000000a', 'nuevo@d.co', 'owner')$$, 'invitar como owner');
select tst.must_fail($$select app.create_invitation('aaaaaaaa-0000-0000-0000-00000000000a', 'a2@a.co', 'asesor')$$, 'invitar a un miembro');
insert into tok values ('para_d',  app.create_invitation('aaaaaaaa-0000-0000-0000-00000000000a', 'Nuevo@D.co', 'asesor'));
insert into tok values ('para_c',  app.create_invitation('aaaaaaaa-0000-0000-0000-00000000000a', 'c1@c.co', 'asesor'));
insert into tok values ('vencida', app.create_invitation('aaaaaaaa-0000-0000-0000-00000000000a', 'b1@b.co', 'solo_lectura'));
do $$ begin
  assert tst.count('select 1 from app.org_invitations') = 3, 'Owner no ve sus invitaciones';
end $$;
select tst.must_fail('select token_sha256 from app.org_invitations', 'se puede leer el hash del token');
reset role;
do $$ begin
  assert (select length(token) from tok where name = 'para_d') = 64, 'Token corto';
  assert not exists (select 1 from app.org_invitations i join tok t on i.token_sha256 = t.token), 'El token se guarda en claro';
end $$;
update app.org_invitations set expires_at = now() - interval '1 minute' where email = 'b1@b.co';

-- B intenta usar la invitación de C y una vencida.
select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$select app.accept_invitation((select token from tok where name = 'para_c'))$$, 'aceptar invitación de otro correo');
select tst.must_fail($$select app.accept_invitation((select token from tok where name = 'vencida'))$$, 'aceptar invitación vencida');
select tst.must_fail($$select app.accept_invitation('0000')$$, 'token inventado');
do $$ begin
  assert (select expired from app.invitation_preview((select token from tok where name = 'vencida'))), 'La vista previa no marca la vencida';
  assert (select email_hint from app.invitation_preview((select token from tok where name = 'para_c'))) = 'c1•••@c.co', 'La vista previa expone el correo completo';
end $$;

-- D acepta la suya (correo distinto en mayúsculas) y no puede reusarla.
reset role; select tst.act_as('d1000000-0000-0000-0000-000000000001', 'aal1'); set role authenticated;
select app.accept_invitation((select token from tok where name = 'para_d'));
select tst.must_fail($$select app.accept_invitation((select token from tok where name = 'para_d'))$$, 'reusar invitación');
do $$ begin
  assert (select count(*) from app.my_memberships() where org_id = 'aaaaaaaa-0000-0000-0000-00000000000a' and role = 'asesor') = 1,
    'D no quedó como asesor de A';
  assert tst.count('select 1 from app.vehicles where org_id = ''aaaaaaaa-0000-0000-0000-00000000000a''') = 1, 'D no ve el inventario de A';
end $$;

-- Revocar: solo owner/admin de la organización.
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$select app.revoke_invitation((select id from app.org_invitations limit 1))$$, 'B revoca invitación de A');
reset role; select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
select app.revoke_invitation((select id from app.org_invitations where email = 'c1@c.co'));
reset role; select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$select app.accept_invitation((select token from tok where name = 'para_c'))$$, 'aceptar invitación revocada');

-- ---------------------------------------------------------------------
-- 3. Aceptación legal (H-03)
-- ---------------------------------------------------------------------
reset role; select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert (select count(*) from app.pending_legal_documents('aaaaaaaa-0000-0000-0000-00000000000a')) = 4, 'El owner debe tener 4 documentos pendientes';
  assert (select count(*) from app.pending_legal_documents('bbbbbbbb-0000-0000-0000-00000000000b')) = 0, 'Ver pendientes de otra organización';
end $$;
reset role; select tst.act_as('a2000000-0000-0000-0000-000000000002', 'aal1'); set role authenticated;
do $$ begin
  assert (select count(*) from app.pending_legal_documents('aaaaaaaa-0000-0000-0000-00000000000a')) = 2, 'El asesor debe tener 2 documentos pendientes';
end $$;

-- Falla cerrada: sin documento vigente de un tipo exigido, el panel se bloquea.
do $$ begin
  assert app.missing_legal_kinds('aaaaaaaa-0000-0000-0000-00000000000a') = '{}', 'Con todos los textos cargados no falta nada';
end $$;
reset role;
alter table app.legal_documents disable trigger legal_documents_ro;
update app.legal_documents set effective_from = effective_from + interval '100 years' where kind = 'contrato_red_aliados';
select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert app.missing_legal_kinds('aaaaaaaa-0000-0000-0000-00000000000a') = '{contrato_red_aliados}', 'Owner: debe faltar el contrato de red';
  assert app.missing_legal_kinds('bbbbbbbb-0000-0000-0000-00000000000b') = '{}', 'Otra organización no debe reportar nada';
end $$;
reset role; select tst.act_as('a2000000-0000-0000-0000-000000000002', 'aal1'); set role authenticated;
do $$ begin
  assert app.missing_legal_kinds('aaaaaaaa-0000-0000-0000-00000000000a') = '{}', 'El asesor no necesita el contrato de red';
end $$;
reset role;
update app.legal_documents set effective_from = effective_from - interval '100 years' where kind = 'contrato_red_aliados';
alter table app.legal_documents enable trigger legal_documents_ro;
select tst.must_fail($$update app.legal_documents set body_markdown = 'otro texto'$$, 'editar un documento legal');
select tst.must_fail($$delete from app.legal_documents$$, 'borrar un documento legal');
select tst.act_as('a2000000-0000-0000-0000-000000000002', 'aal1'); set role authenticated;

-- El servidor registra la aceptación con IP.
reset role; set role service_role;
select tst.must_fail($$select app.record_legal_acceptance('a1000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-00000000000b',
  array(select id from app.current_legal_documents), '1.2.3.4', 'x')$$, 'aceptar por una organización ajena');
select app.record_legal_acceptance('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-00000000000a',
  array(select id from app.current_legal_documents), '181.50.1.1', 'Mozilla/5.0 prueba');
reset role;
select tst.must_fail($$update app.legal_acceptances set ip = '9.9.9.9'$$, 'editar una aceptación');
select tst.must_fail($$delete from app.legal_acceptances$$, 'borrar una aceptación');

select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert (select count(*) from app.pending_legal_documents('aaaaaaaa-0000-0000-0000-00000000000a')) = 0, 'Siguen pendientes tras aceptar';
end $$;

-- Nueva versión de la política: vuelve a quedar pendiente.
reset role;
insert into app.legal_documents (kind, version, body_markdown, effective_from)
values ('politica_datos', '2027-01-v2', '# Política v2', now());
select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert (select count(*) from app.pending_legal_documents('aaaaaaaa-0000-0000-0000-00000000000a')) = 1, 'Una versión nueva no exige re-aceptar';
end $$;

reset role;
\echo '✔ 20_cuentas: OK'
