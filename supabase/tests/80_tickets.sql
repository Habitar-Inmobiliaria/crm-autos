-- =====================================================================
-- Tickets de trámites: aislamiento, pertenencia, reglas de cierre,
-- documentos solo para roles que escriben y bitácora append-only.
-- Usa los datos de 10_aislamiento.sql y 30_inventario.sql
-- (A1 owner, A2 asesor, A3 solo lectura de A; B1 owner de B; E1 staff).
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

-- Datos de A: un lead y soportes de trámite. B: un archivo y un vehículo.
insert into app.contacts (id, org_id, full_name, phone_e164, source) values
 ('0a000000-0000-0000-0000-00000000c0a1', 'aaaaaaaa-0000-0000-0000-00000000000a', 'Comprador de A', '+573120000000', 'whatsapp');
insert into app.leads (id, org_id, contact_id, vehicle_id) values
 ('0a000000-0000-0000-0000-0000000001a1', 'aaaaaaaa-0000-0000-0000-00000000000a', '0a000000-0000-0000-0000-00000000c0a1', '0a000000-0000-0000-0000-0000000000a1');
insert into app.leads (id, org_id, contact_id) values
 ('0b000000-0000-0000-0000-0000000001b1', 'bbbbbbbb-0000-0000-0000-00000000000b', '0b000000-0000-0000-0000-00000000c0b1');
insert into app.files (id, org_id, storage_key, mime, purpose) values
 ('f7a00000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-00000000000a', 'org/a/t1.pdf', 'application/pdf', 'documento_tramite'),
 ('f7a00000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-00000000000a', 'org/a/p1.pdf', 'application/pdf', 'peritaje'),
 ('f7b00000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-00000000000b', 'org/b/t1.pdf', 'application/pdf', 'documento_tramite');

-- ---------------------------------------------------------------------
-- 1. El asesor de A crea un traspaso desde la plantilla
-- ---------------------------------------------------------------------
select tst.act_as('a2000000-0000-0000-0000-000000000002', 'aal1'); set role authenticated;
insert into app.tickets (id, org_id, kind, title, vehicle_id, lead_id, template_id, assigned_to)
select '7a000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-00000000000a', 'traspaso',
       'Traspaso AAA111', '0a000000-0000-0000-0000-0000000000a1', '0a000000-0000-0000-0000-0000000001a1', id,
       'a2000000-0000-0000-0000-000000000002'
  from app.ticket_templates where code = 'traspaso' and version = 1;
insert into app.tickets (id, org_id, kind, title, vehicle_id)
values ('7a000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-00000000000a', 'otro', 'Lavar y alistar', '0a000000-0000-0000-0000-0000000000a1');
do $$ begin
  assert (select code from app.tickets where id = '7a000000-0000-0000-0000-000000000001') = 'T-0001', 'Consecutivo inicial';
  assert (select code from app.tickets where id = '7a000000-0000-0000-0000-000000000002') = 'T-0002', 'Consecutivo siguiente';
  assert tst.count('select 1 from app.ticket_items where ticket_id = ''7a000000-0000-0000-0000-000000000001''') = 15, 'No copió los ítems de la plantilla';
  assert (select created_by from app.tickets where id = '7a000000-0000-0000-0000-000000000001') = 'a2000000-0000-0000-0000-000000000002', 'Creador no es la sesión';
  assert tst.count('select 1 from app.ticket_events where ticket_id = ''7a000000-0000-0000-0000-000000000001'' and event = ''creado''') = 1, 'Falta evento de creación';
end $$;

-- Pertenencia
select tst.must_fail($$insert into app.tickets (org_id, kind, title, vehicle_id)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'otro', 'Ajeno', '0b000000-0000-0000-0000-0000000000b1')$$, 'ticket con vehículo de B');
select tst.must_fail($$insert into app.tickets (org_id, kind, title, vehicle_id)
  values ('bbbbbbbb-0000-0000-0000-00000000000b', 'otro', 'En B', '0b000000-0000-0000-0000-0000000000b1')$$, 'A crea ticket en B');
select tst.must_fail($$update app.tickets set lead_id = '0b000000-0000-0000-0000-0000000001b1'
  where id = '7a000000-0000-0000-0000-000000000002'$$, 'enlazar lead de B');
select tst.must_fail($$update app.tickets set assigned_to = 'b1000000-0000-0000-0000-000000000001'
  where id = '7a000000-0000-0000-0000-000000000002'$$, 'asignar a usuario de B');
select tst.must_fail($$update app.tickets set assigned_to = 'a3000000-0000-0000-0000-000000000003'
  where id = '7a000000-0000-0000-0000-000000000002'$$, 'asignar a solo lectura');
select tst.must_fail($$update app.ticket_items set file_id = 'f7b00000-0000-0000-0000-000000000001'
  where ticket_id = '7a000000-0000-0000-0000-000000000001' and sort_order = 20$$, 'adjuntar archivo de B');
select tst.must_fail($$update app.tickets set kind = 'peritaje' where id = '7a000000-0000-0000-0000-000000000001'$$, 'cambiar el tipo');
select tst.must_fail($$insert into app.tickets (org_id, kind, title, vehicle_id, template_id)
  select 'aaaaaaaa-0000-0000-0000-00000000000a', 'otro', 'x', '0a000000-0000-0000-0000-0000000000a1', id
  from app.ticket_templates where code = 'peritaje'$$, 'plantilla de otro tipo');

-- ---------------------------------------------------------------------
-- 2. Reglas de cierre
-- ---------------------------------------------------------------------
select tst.must_fail($$update app.tickets set status = 'resuelto' where id = '7a000000-0000-0000-0000-000000000001'$$, 'resolver con pendientes');
select tst.must_fail($$update app.ticket_items set required = false
  where ticket_id = '7a000000-0000-0000-0000-000000000001' and sort_order = 0$$, 'volver opcional un requisito');
select tst.must_fail($$update app.ticket_items set label = 'x'
  where ticket_id = '7a000000-0000-0000-0000-000000000001' and sort_order = 0$$, 'reescribir un requisito');
select tst.must_fail($$delete from app.ticket_items
  where ticket_id = '7a000000-0000-0000-0000-000000000001' and sort_order = 0$$, 'borrar un requisito');
select tst.must_fail($$update app.ticket_items set status = 'no_aplica'
  where ticket_id = '7a000000-0000-0000-0000-000000000001' and sort_order = 0$$, 'requisito obligatorio como no aplica');

-- Completar todo sin soportes: debe fallar por falta de archivo.
update app.ticket_items set status = case when required then 'hecho' else 'no_aplica' end
 where ticket_id = '7a000000-0000-0000-0000-000000000001';
select tst.must_fail($$update app.tickets set status = 'resuelto' where id = '7a000000-0000-0000-0000-000000000001'$$, 'resolver sin soportes');
update app.ticket_items set file_id = 'f7a00000-0000-0000-0000-000000000001'
 where ticket_id = '7a000000-0000-0000-0000-000000000001' and needs_file and status = 'hecho';
update app.tickets set status = 'resuelto', close_note = 'Licencia recibida' where id = '7a000000-0000-0000-0000-000000000001';
do $$ begin
  assert (select closed_at is not null and docs_retain_until > current_date + 3650 - 5
            from app.tickets where id = '7a000000-0000-0000-0000-000000000001'), 'No fijó cierre ni conservación';
  assert (select done_by from app.ticket_items where ticket_id = '7a000000-0000-0000-0000-000000000001' and sort_order = 0)
         = 'a2000000-0000-0000-0000-000000000002', 'done_by no es la sesión';
  assert tst.count('select 1 from app.ticket_events where ticket_id = ''7a000000-0000-0000-0000-000000000001'' and event = ''estado''') = 1, 'Falta evento de estado';
end $$;
select tst.must_fail($$update app.tickets set title = 'cambiado' where id = '7a000000-0000-0000-0000-000000000001'$$, 'editar ticket cerrado');
select tst.must_fail($$update app.ticket_items set note = 'x' where ticket_id = '7a000000-0000-0000-0000-000000000001'$$, 'editar ítems de ticket cerrado');

-- Peritaje: exige perito.
insert into app.tickets (id, org_id, kind, title, vehicle_id, template_id)
select '7a000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-00000000000a', 'peritaje', 'Peritaje AAA111',
       '0a000000-0000-0000-0000-0000000000a1', id from app.ticket_templates where code = 'peritaje';
update app.ticket_items set status = 'hecho', file_id = case when needs_file then 'f7a00000-0000-0000-0000-000000000002'::uuid end
 where ticket_id = '7a000000-0000-0000-0000-000000000003';
select tst.must_fail($$update app.tickets set status = 'resuelto' where id = '7a000000-0000-0000-0000-000000000003'$$, 'peritaje sin perito');
update app.tickets set third_party_kind = 'perito', third_party_name = 'CDA de prueba', status = 'resuelto'
 where id = '7a000000-0000-0000-0000-000000000003';

-- ---------------------------------------------------------------------
-- 3. Bitácora: comentarios, append-only y supresión
-- ---------------------------------------------------------------------
insert into app.ticket_events (ticket_id, event, body) values ('7a000000-0000-0000-0000-000000000001', 'comentario', 'El comprador Juan pidió fecha');
select tst.must_fail($$insert into app.ticket_events (ticket_id, event, payload)
  values ('7a000000-0000-0000-0000-000000000001', 'estado', '{"to":"resuelto"}')$$, 'falsificar evento de estado');
select tst.must_fail($$update app.ticket_events set body = 'otro' where event = 'comentario'$$, 'editar comentario');
select tst.must_fail($$delete from app.ticket_events$$, 'borrar bitácora');
do $$ begin
  assert (select actor_user_id from app.ticket_events where event = 'comentario' limit 1) = 'a2000000-0000-0000-0000-000000000002', 'Actor falsificable';
  assert (select app.redact_ticket_notes_for_lead('0a000000-0000-0000-0000-0000000001a1')) = 1, 'No redactó el comentario';
  assert (select body is null and redacted_at is not null from app.ticket_events where event = 'comentario' limit 1), 'Comentario sigue visible';
end $$;

-- ---------------------------------------------------------------------
-- 4. Lectura por rol y por organización
-- ---------------------------------------------------------------------
reset role; select tst.act_as('a3000000-0000-0000-0000-000000000003', 'aal1'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.tickets') = 3, 'Solo lectura debe ver los tickets';
  assert tst.count('select 1 from app.files where purpose = ''documento_tramite''') = 0, 'Solo lectura ve documentos de trámite';
  assert tst.count('select 1 from app.files where purpose = ''peritaje''') = 1, 'Solo lectura debe ver el peritaje';
end $$;
select tst.must_fail($$insert into app.tickets (org_id, kind, title, vehicle_id)
  values ('aaaaaaaa-0000-0000-0000-00000000000a', 'otro', 'x', '0a000000-0000-0000-0000-0000000000a1')$$, 'solo lectura crea ticket');
select tst.must_fail($$insert into app.ticket_events (ticket_id, event, body)
  values ('7a000000-0000-0000-0000-000000000002', 'comentario', 'x')$$, 'solo lectura comenta');

reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.tickets') = 0, 'B ve tickets de A';
  assert tst.count('select 1 from app.ticket_items') = 0, 'B ve ítems de A';
  assert tst.count('select 1 from app.ticket_events') = 0, 'B ve la bitácora de A';
  assert (select app.redact_ticket_notes_for_lead('0a000000-0000-0000-0000-0000000001a1')) = 0, 'B redacta notas de A';
end $$;

reset role; select tst.act_as('e1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.tickets') = 0, 'Staff ve tickets';
  assert tst.count('select 1 from app.files where purpose = ''documento_tramite''') = 0, 'Staff ve documentos de trámite';
end $$;

reset role; select tst.act_as(null); set role anon;
select tst.must_fail('select * from app.tickets', 'anon lee tickets');
select tst.must_fail('select * from app.ticket_templates', 'anon lee plantillas');
reset role;

\echo '✔ 80_tickets: OK'
