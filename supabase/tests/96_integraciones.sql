-- =====================================================================
-- Integraciones: citas, cola de mensajes (Ley 1581 / Ley 2300 / ventana
-- de 24 h de WhatsApp), webhook entrante, autorización por botón,
-- opt-out, credenciales ocultas y supresión.
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

-- B conecta WhatsApp (lo hace el servidor con service_role).
reset role;
grant all on tst.ids to service_role;
insert into app.whatsapp_accounts (org_id, phone_number_id, waba_id, display_phone, access_token_enc)
values ('bbbbbbbb-0000-0000-0000-00000000000b', '1111', '2222', '+57 300 000 0000', 'v1.cifrado.falso');
insert into app.whatsapp_templates (org_id, name, language, category, body, param_count, status) values
 ('bbbbbbbb-0000-0000-0000-00000000000b', 'recordatorio_cita', 'es', 'utility', 'Hola {{1}}, te esperamos', 1, 'APPROVED'),
 ('bbbbbbbb-0000-0000-0000-00000000000b', 'oferta', 'es', 'marketing', 'Llegó un carro para ti', 0, 'APPROVED');

-- ---------------------------------------------------------------------
-- 1. Credenciales: ningún usuario las lee
-- ---------------------------------------------------------------------
select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail('select access_token_enc from app.whatsapp_accounts', 'aliado lee el token de WhatsApp');
select tst.must_fail('select refresh_token_enc from app.google_connections', 'aliado lee tokens de Google');
do $$ begin
  assert (select wa_display_phone from app.my_integrations('bbbbbbbb-0000-0000-0000-00000000000b')) = '+57 300 000 0000',
    'B no ve su número conectado';
  assert (select wa_display_phone from app.my_integrations('aaaaaaaa-0000-0000-0000-00000000000a')) is null,
    'B ve la integración de A';
  assert tst.count('select 1 from app.whatsapp_templates') = 2, 'B no ve sus plantillas';
end $$;
-- Un registro manual no puede hacerse pasar por un envío de la plataforma.
insert into app.communications (org_id, contact_id, channel, kind, direction, summary, provider_msg_id, status, body, sent_by)
select org_id, contact_id, 'whatsapp', 'servicio', 'saliente', 'Le escribí desde el celular', 'wamid.FALSO', 'leido', 'falso',
       'b1000000-0000-0000-0000-000000000001' from app.leads where org_id = 'bbbbbbbb-0000-0000-0000-00000000000b' limit 1;
do $$ begin
  assert (select status = 'registrado' and provider_msg_id is null and body is null from app.communications
           where summary = 'Le escribí desde el celular'), 'El registro manual fingió un envío';
end $$;
select tst.must_fail($$update app.communications set status = 'enviado'$$, 'editar mensajes');

-- Lead nuevo con correo, sin autorización.
insert into tst.ids values ('ilead', app.create_lead('bbbbbbbb-0000-0000-0000-00000000000b',
  'Pedro Prueba', '+573005556677', 'whatsapp'));
update app.contacts set email = 'pedro@example.com' where phone_e164 = '+573005556677';

-- ---------------------------------------------------------------------
-- 2. Citas
-- ---------------------------------------------------------------------
insert into app.appointments (org_id, lead_id, starts_at, ends_at, place, notes)
select 'bbbbbbbb-0000-0000-0000-00000000000b', v, '2026-12-18 15:00-05', '2026-12-18 16:00-05', 'Patio Calarcá', 'Trae la tarjeta'
  from tst.ids where k = 'ilead';
select tst.must_fail($$insert into app.appointments (org_id, lead_id, starts_at, ends_at)
  select 'bbbbbbbb-0000-0000-0000-00000000000b', v, '2026-12-18 16:00-05', '2026-12-18 15:00-05' from tst.ids where k = 'ilead'$$,
  'cita que termina antes de empezar');
do $$ begin
  assert tst.count($q$select 1 from app.lead_activities where kind = 'cita' and body like '%18/12/2026 15:00%'$q$) = 1,
    'La cita no quedó en la bitácora';
end $$;

-- ---------------------------------------------------------------------
-- 3. Cola de mensajes
-- ---------------------------------------------------------------------
select tst.must_fail($$select app.queue_message((select v from tst.ids where k = 'ilead'), 'email', 'servicio', 'Hola', 'Info')$$,
  'correo sin autorización de datos');
select tst.must_fail($$select app.queue_message((select v from tst.ids where k = 'ilead'), 'whatsapp', 'servicio', null, 'Hola')$$,
  'WhatsApp libre fuera de la ventana de 24 h');
select tst.must_fail($$select app.queue_message((select v from tst.ids where k = 'ilead'), 'whatsapp', 'servicio', null, null, 'recordatorio_cita', 'es')$$,
  'plantilla sin autorización de datos');

-- El cliente escribe: abre la ventana de 24 h (webhook, service_role).
reset role; set role service_role;
do $$
declare r jsonb;
begin
  r := app.record_inbound_whatsapp('1111', '+573005556677', 'Pedro', 'wamid.IN1', 'Hola, ¿sigue disponible?', now());
  assert (r->>'ok')::boolean and (r->>'send_privacy_prompt')::boolean, 'Debía pedir autorización: ' || r::text;
  assert (r->>'lead_id') is not null, 'No ligó el mensaje al lead abierto';
  r := app.record_inbound_whatsapp('1111', '+573005556677', 'Pedro', 'wamid.IN1', 'Hola, ¿sigue disponible?', now());
  assert (r->>'duplicate')::boolean, 'El reintento de Meta duplicó el mensaje';
  r := app.record_inbound_whatsapp('9999', '+573005556677', 'Pedro', 'wamid.IN2', 'x', now());
  assert not (r->>'ok')::boolean, 'Aceptó un número no registrado';
  -- Un desconocido escribe: se crea el contacto, sin lead.
  r := app.record_inbound_whatsapp('1111', '+573007778899', 'Ana', 'wamid.IN3', 'Busco camioneta', now());
  assert (r->>'new_contact')::boolean and (r->>'lead_id') is null, 'Contacto nuevo mal creado';
end $$;
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;

insert into tst.ids select 'imsg1', (app.queue_message((select v from tst.ids where k = 'ilead'), 'whatsapp', 'servicio', null, 'Sí, sigue disponible')).id;
do $$ begin
  assert (select kind = 'solicitada_por_titular' and status = 'en_cola' from app.communications
           where id = (select v from tst.ids where k = 'imsg1')), 'Respuesta en ventana mal clasificada';
end $$;
-- Plantilla de marketing: la base la marca comercial aunque el asesor diga "servicio".
-- (Sin autorización de contacto comercial, la Ley 2300 la bloquea.)
select tst.must_fail($$select app.queue_message((select v from tst.ids where k = 'ilead'), 'whatsapp', 'servicio', null, null, 'oferta', 'es')$$,
  'plantilla de marketing sin autorización comercial');

-- El servidor confirma el envío: aparece en la bitácora.
reset role; set role service_role;
select app.mark_message((select v from tst.ids where k = 'imsg1'), 'enviado', 'wamid.OUT1');
select app.update_message_status('wamid.OUT1', 'leido');
select app.update_message_status('wamid.OUT1', 'entregado');   -- llega tarde: no retrocede
do $$ begin
  assert (select status from app.communications where provider_msg_id = 'wamid.OUT1') = 'leido', 'El estado retrocedió';
end $$;

-- Autorización con botón (gestión + contacto comercial).
select app.record_whatsapp_consent((select contact_id from app.leads where id = (select v from tst.ids where k = 'ilead')),
  array['gestion_venta','contacto_comercial'], 'wamid.BTN1', 'Autorizo todo');
select app.record_whatsapp_consent((select contact_id from app.leads where id = (select v from tst.ids where k = 'ilead')),
  array['gestion_venta','contacto_comercial'], 'wamid.BTN1', 'Autorizo todo');
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count($q$select 1 from app.data_consents where evidence->>'wamid' = 'wamid.BTN1'$q$) = 1, 'Botón duplicó la autorización';
  assert tst.count($q$select 1 from app.lead_activities where kind = 'whatsapp' and body like 'Enviado:%'$q$) = 1, 'Envío no quedó en bitácora';
  assert tst.count($q$select 1 from app.lead_activities where kind = 'whatsapp' and body like 'Recibido:%'$q$) = 1, 'Recibido no quedó en bitácora';
end $$;
-- Ya con autorización: correo de servicio sí.
select app.queue_message((select v from tst.ids where k = 'ilead'), 'email', 'servicio', 'Tu cita', 'Te esperamos el jueves');

-- ---------------------------------------------------------------------
-- 4. Ley 2300: una vez por semana entre TODOS los canales (fechas fijas)
-- ---------------------------------------------------------------------
reset role;
insert into app.contact_channel_authorizations (contact_id, channel, authorized)
select contact_id, 'email', true from app.leads where id = (select v from tst.ids where k = 'ilead')
on conflict (contact_id, channel) do update set authorized = true;
insert into app.communications (org_id, contact_id, channel, kind, sent_at, status)
select org_id, contact_id, 'whatsapp', 'comercial', '2026-11-23 10:00-05', 'enviado'
  from app.leads where id = (select v from tst.ids where k = 'ilead');
do $$
declare c uuid := (select contact_id from app.leads where id = (select v from tst.ids where k = 'ilead'));
begin
  assert app.commercial_contact_block_reason(c, 'email', '2026-11-25 10:00-05') = 'limite_semanal', 'Permitió otro canal la misma semana';
  assert app.commercial_contact_block_reason(c, 'email', '2026-12-01 10:00-05') is null, 'Bloqueó la semana siguiente';
  assert app.commercial_contact_block_reason(c, 'email', '2026-12-01 19:30-05') = 'fuera_de_horario', 'Permitió fuera de horario';
  assert app.commercial_contact_block_reason(c, 'email', '2026-11-29 10:00-05') = 'domingo_o_festivo', 'Permitió domingo';
end $$;

-- Opt-out: escribe BAJA.
set role service_role;
select app.whatsapp_opt_out((select contact_id from app.leads where id = (select v from tst.ids where k = 'ilead')), 'BAJA');
reset role;
do $$ begin
  assert app.commercial_contact_block_reason((select contact_id from app.leads where id = (select v from tst.ids where k = 'ilead')),
    'whatsapp', '2026-12-01 10:00-05') = 'canal_no_autorizado', 'BAJA no cerró el canal';
  assert tst.count($q$select 1 from app.data_subject_requests where kind = 'revocatoria'$q$) >= 1, 'Sin constancia del opt-out';
end $$;

-- ---------------------------------------------------------------------
-- 5. Aislamiento y anon
-- ---------------------------------------------------------------------
select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.contact_messages') = 0, 'A ve mensajes de B';
  assert tst.count('select 1 from app.appointments') = 0, 'A ve citas de B';
  assert tst.count('select 1 from app.whatsapp_templates') = 0, 'A ve plantillas de B';
end $$;
select tst.must_fail($$select app.queue_message((select v from tst.ids where k = 'ilead'), 'email', 'servicio', 'x', 'y')$$,
  'A envía mensajes al lead de B');
select tst.must_fail($$select app.record_inbound_whatsapp('1111', '+573001234567', 'x', 'w', 'x', now())$$,
  'un aliado simula mensajes entrantes');
select tst.must_fail($$select app.mark_message(gen_random_uuid(), 'enviado')$$, 'un aliado marca envíos');
reset role; select tst.act_as(null); set role anon;
select tst.must_fail('select * from app.contact_messages', 'anon lee mensajes');
select tst.must_fail($$select app.update_message_status('wamid.OUT1', 'fallido')$$, 'anon cambia estados');

-- ---------------------------------------------------------------------
-- 6. Supresión: se borra el contenido de mensajes y citas
-- ---------------------------------------------------------------------
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
select app.anonymize_contact((select contact_id from app.leads where id = (select v from tst.ids where k = 'ilead')), 'whatsapp', 'Pidió borrar');
reset role;
do $$ begin
  assert tst.count($q$select 1 from app.communications where body like '%disponible%' or to_address = 'pedro@example.com'$q$) = 0,
    'Quedó contenido de mensajes del titular';
  assert tst.count($q$select 1 from app.appointments where place is not null or notes is not null$q$) = 0, 'Quedaron datos de la cita';
end $$;

\echo '✔ 96_integraciones: OK'
