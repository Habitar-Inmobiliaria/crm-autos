-- =====================================================================
-- Leads: embudo, reglas por etapa, autorización (Ley 1581), supresión y
-- retención. Parte del estado de 70_red.sql: el carro de A está en la red
-- de A y B; el de C está en otra red.
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

create table tst.ids (k text primary key, v uuid);
grant all on tst.ids to authenticated, anon;

-- ---------------------------------------------------------------------
-- 1. Crear leads (B, owner con aal2)
-- ---------------------------------------------------------------------
select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
insert into tst.ids values ('lead1', app.create_lead('bbbbbbbb-0000-0000-0000-00000000000b',
  'Laura Compradora', '+573001112233', 'whatsapp', '0a000000-0000-0000-0000-0000000000a1', null, 'Pregunta por la camioneta de A'));
do $$ begin
  assert (select v from tst.ids where k = 'lead1') = app.create_lead('bbbbbbbb-0000-0000-0000-00000000000b',
    'Laura', '+573001112233', 'whatsapp', '0a000000-0000-0000-0000-0000000000a1'), 'Duplicó el lead abierto';
  assert tst.count('select 1 from app.contacts where phone_e164 = ''+573001112233''') = 1, 'Duplicó el contacto';
  assert tst.count('select 1 from app.lead_board') = 1, 'B no ve su lead en el tablero';
  assert (select vehicle_from_network from app.lead_board), 'El carro de A debía marcarse como de la red';
  assert not (select has_consent from app.lead_board), 'Sin autorización registrada';
  assert tst.count($q$select 1 from app.lead_activities where kind = 'cambio_etapa'$q$) = 1, 'No registró la etapa inicial';
end $$;
select tst.must_fail($$select app.create_lead('bbbbbbbb-0000-0000-0000-00000000000b', 'X', '+573001110000', 'whatsapp',
  '0c000000-0000-0000-0000-0000000000c1')$$, 'lead con carro de una red ajena');
select tst.must_fail($$select app.create_lead('bbbbbbbb-0000-0000-0000-00000000000b', 'X', '3001110000', 'whatsapp')$$,
  'teléfono sin formato internacional');
select tst.must_fail($$select app.create_lead('aaaaaaaa-0000-0000-0000-00000000000a', 'X', '+573001110000', 'whatsapp')$$,
  'B crea leads en la org de A');
select tst.must_fail($$insert into app.lead_activities (lead_id, kind, body, user_id)
  select v, 'cambio_etapa', 'falso', 'b1000000-0000-0000-0000-000000000001' from tst.ids where k = 'lead1'$$,
  'cambio de etapa escrito a mano');
insert into app.lead_activities (lead_id, kind, body, user_id)
  select v, 'nota', 'Llamar el viernes; vive en Calarcá', 'b1000000-0000-0000-0000-000000000001' from tst.ids where k = 'lead1';

-- ---------------------------------------------------------------------
-- 2. Reglas por etapa
-- ---------------------------------------------------------------------
select tst.must_fail($$update app.leads set stage = 'buscando' where id = (select v from tst.ids where k = 'lead1')$$,
  'Buscándole carro sin criterios');
select tst.must_fail($$update app.leads set stage = 'buscando', wants = '{"tipo":"camioneta"}'
  where id = (select v from tst.ids where k = 'lead1')$$, 'Buscándole carro sin fecha de seguimiento');
update app.leads set stage = 'buscando', wants = '{"tipo":"camioneta","precio_max":90000000}', next_action_at = now() + interval '3 days'
 where id = (select v from tst.ids where k = 'lead1');
select tst.must_fail($$update app.leads set stage = 'perdido' where id = (select v from tst.ids where k = 'lead1')$$,
  'perdido sin motivo');
select tst.must_fail($$update app.leads set stage = 'financiacion' where id = (select v from tst.ids where k = 'lead1')$$,
  'financiación sin autorización');

-- Autorización: validaciones
select tst.must_fail($$select app.record_lead_consent((select v from tst.ids where k = 'lead1'),
  array['contacto_comercial'], 'whatsapp', 'Respondió SI')$$, 'autorización sin gestion_venta');
select tst.must_fail($$select app.record_lead_consent((select v from tst.ids where k = 'lead1'),
  array['gestion_venta','vender_base_de_datos'], 'whatsapp', 'Respondió SI')$$, 'finalidad inventada');
select tst.must_fail($$select app.record_lead_consent((select v from tst.ids where k = 'lead1'),
  array['gestion_venta'], 'whatsapp', '')$$, 'autorización sin evidencia');

select app.record_lead_consent((select v from tst.ids where k = 'lead1'), array['gestion_venta','contacto_comercial'],
  'whatsapp', 'Respondió "Sí, acepto" al aviso el 15/12/2026 10:02');
select tst.must_fail($$update app.leads set stage = 'financiacion' where id = (select v from tst.ids where k = 'lead1')$$,
  'financiación sin la finalidad de compartir con financiera');
select app.record_lead_consent((select v from tst.ids where k = 'lead1'), array['gestion_venta','compartir_con_financiera'],
  'whatsapp', 'Aceptó que su solicitud vaya a Banco X');
update app.leads set stage = 'financiacion', financing_entity = 'Banco X', financing_status = 'radicada', financing_amount_cop = 40000000
 where id = (select v from tst.ids where k = 'lead1');
select tst.must_fail($$update app.leads set financing_status = 'puntaje_650' where id = (select v from tst.ids where k = 'lead1')$$,
  'estado de financiación libre');
do $$ begin
  assert (select has_consent and can_market from app.lead_board), 'La autorización no se refleja en el tablero';
  assert (select authorized from app.contact_channel_authorizations), 'No autorizó el canal WhatsApp';
  assert tst.count($q$select 1 from app.lead_activities where kind = 'cambio_etapa'$q$) = 3, 'Bitácora de etapas incompleta';
  assert tst.count($q$select 1 from app.lead_stage_events where to_stage = 'financiacion' and from_stage = 'buscando'$q$) = 1, 'Historial de etapas incompleto';
end $$;

-- ---------------------------------------------------------------------
-- 3. Aislamiento: A no ve ni toca el lead de B (aunque el carro sea de A)
-- ---------------------------------------------------------------------
reset role; select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.lead_board') = 0, 'A ve el lead de B';
  assert tst.count('select 1 from app.lead_activities') = 0, 'A ve la bitácora de B';
  assert tst.count('select 1 from app.data_subject_requests') = 0, 'A ve solicitudes de B';
  assert tst.count('select 1 from app.lead_stage_events') = 0, 'A ve el historial de B';
end $$;
select tst.must_fail($$select app.anonymize_contact((select contact_id from app.leads limit 1), 'whatsapp')$$, 'A suprime datos de B');
select tst.must_fail($$select app.record_lead_consent((select v from tst.ids where k = 'lead1'), array['gestion_venta'], 'whatsapp', 'x y')$$,
  'A registra autorización en lead de B');

reset role; select tst.act_as(null); set role anon;
select tst.must_fail('select * from app.lead_board', 'anon lee el tablero');
select tst.must_fail($$select app.create_lead('bbbbbbbb-0000-0000-0000-00000000000b', 'X', '+573001110000', 'web')$$, 'anon crea leads');
select tst.must_fail('select app.apply_lead_retention()', 'anon ejecuta la retención');

-- ---------------------------------------------------------------------
-- 4. Supresión pedida por el titular
-- ---------------------------------------------------------------------
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail('select app.apply_lead_retention()', 'un aliado ejecuta la retención');
select app.anonymize_contact((select contact_id from app.leads where id = (select v from tst.ids where k = 'lead1')),
  'whatsapp', 'Pidió por WhatsApp que lo borráramos');
do $$ begin
  assert tst.count('select 1 from app.lead_board') = 0, 'El lead anonimizado sigue en el tablero';
  assert tst.count($q$select 1 from app.contacts where phone_e164 = '+573001112233' or full_name = 'Laura Compradora'$q$) = 0, 'Quedaron datos del titular';
  assert tst.count($q$select 1 from app.lead_activities where body like '%Calarcá%'$q$) = 0, 'Quedaron notas con datos del titular';
  assert tst.count($q$select 1 from app.data_consents where revoked_at is null and contact_id is not null
                      and org_id = 'bbbbbbbb-0000-0000-0000-00000000000b'$q$) = 0, 'Quedaron autorizaciones vigentes';
  assert tst.count($q$select 1 from app.data_subject_requests where kind = 'supresion' and resolved_at is not null$q$) = 1, 'Sin constancia de la supresión';
end $$;
select tst.must_fail($$update app.leads set stage = 'nuevo' where id = (select v from tst.ids where k = 'lead1')$$, 'editar lead anonimizado');
-- El mismo titular puede volver a escribir: entra como contacto nuevo.
select app.create_lead('bbbbbbbb-0000-0000-0000-00000000000b', 'Laura', '+573001112233', 'whatsapp');
do $$ begin assert tst.count('select 1 from app.lead_board') = 1, 'No pudo volver a entrar el titular'; end $$;

-- ---------------------------------------------------------------------
-- 5. Retención (como lo correría pg_cron con service_role)
-- ---------------------------------------------------------------------
reset role;
insert into app.contacts (id, org_id, full_name, phone_e164, source, created_at) values
 ('0b000000-0000-0000-0000-00000000c0b2', 'bbbbbbbb-0000-0000-0000-00000000000b', 'Viejo Perdido', '+573009990001', 'whatsapp', now() - interval '2 years'),
 ('0b000000-0000-0000-0000-00000000c0b3', 'bbbbbbbb-0000-0000-0000-00000000000b', 'Vendido Reciente', '+573009990002', 'whatsapp', now() - interval '2 years');
alter table app.leads disable trigger leads_guard;
insert into app.leads (org_id, contact_id, stage, lost_reason, updated_at, stage_changed_at) values
 ('bbbbbbbb-0000-0000-0000-00000000000b', '0b000000-0000-0000-0000-00000000c0b2', 'perdido', 'Compró en otro lado', now() - interval '13 months', now() - interval '13 months'),
 ('bbbbbbbb-0000-0000-0000-00000000000b', '0b000000-0000-0000-0000-00000000c0b3', 'vendido', null, now() - interval '13 months', now() - interval '13 months');
alter table app.leads enable trigger leads_guard;
set role service_role;
do $$ begin
  assert app.apply_lead_retention() = 1, 'Retención: debía anonimizar solo al perdido viejo';
  assert (select deleted_at is null from app.contacts where id = '0b000000-0000-0000-0000-00000000c0b3'), 'Anonimizó un vendido dentro del plazo';
  assert (select deleted_at is not null from app.contacts where id = '0b000000-0000-0000-0000-00000000c0b2'), 'No anonimizó el perdido viejo';
end $$;
reset role;

\echo '✔ 80_leads: OK'
