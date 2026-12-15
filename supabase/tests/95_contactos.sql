-- =====================================================================
-- Contactos y comunicaciones. Parte del estado de 90_coincidencias.sql.
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
insert into tst.ids select 'mario', contact_id from app.leads where id = (select v from tst.ids where k = 'lead2');

-- Registro de comunicaciones
insert into app.communications (org_id, contact_id, channel, kind, direction, summary, lead_id, sent_by, sent_at)
select 'bbbbbbbb-0000-0000-0000-00000000000b', (select v from tst.ids where k = 'mario'), 'whatsapp', 'servicio', 'entrante',
       'Preguntó si recibimos su carro en parte de pago', (select v from tst.ids where k = 'lead2'),
       'b1000000-0000-0000-0000-000000000001', now();
insert into app.communications (org_id, contact_id, channel, kind, direction, summary, sent_by, sent_at)
select 'bbbbbbbb-0000-0000-0000-00000000000b', (select v from tst.ids where k = 'mario'), 'llamada', 'servicio', 'saliente',
       'Le confirmé la cita del sábado', 'b1000000-0000-0000-0000-000000000001', now();
do $$ begin
  assert (select kind::text from app.communications where direction = 'entrante') = 'solicitada_por_titular', 'Entrante mal clasificada';
  assert (select total_leads from app.contact_directory where id = (select v from tst.ids where k = 'mario')) = 1, 'Conteo de leads';
end $$;
-- Ley 2300: oferta comercial a quien no autorizó, bloqueada.
select tst.must_fail($$insert into app.communications (org_id, contact_id, channel, kind, direction, summary, sent_at)
  select 'bbbbbbbb-0000-0000-0000-00000000000b', v, 'whatsapp', 'comercial', 'saliente', 'Oferta', now() from tst.ids where k = 'mario'$$,
  'oferta comercial sin autorización');
select tst.must_fail($$insert into app.communications (org_id, contact_id, channel, kind, direction, summary, lead_id)
  select 'bbbbbbbb-0000-0000-0000-00000000000b', (select v from tst.ids where k = 'mario'), 'llamada', 'servicio', 'saliente', 'x',
         (select v from tst.ids where k = 'lead1')$$, 'comunicación ligada a un lead de otro contacto');

-- Autorización a nivel de contacto
select app.record_contact_consent((select v from tst.ids where k = 'mario'), array['gestion_venta','contacto_comercial'], 'whatsapp', 'Respondió SÍ');
do $$ begin
  assert (select can_market from app.contact_directory where id = (select v from tst.ids where k = 'mario')), 'No refleja la autorización';
  assert (select has_consent from app.lead_board where id = (select v from tst.ids where k = 'lead2')), 'El lead no ve la autorización del contacto';
end $$;

-- Aislamiento
reset role; select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count($q$select 1 from app.contact_directory where org_id = 'bbbbbbbb-0000-0000-0000-00000000000b'$q$) = 0, 'A ve contactos de B';
  assert tst.count($q$select 1 from app.communications where org_id = 'bbbbbbbb-0000-0000-0000-00000000000b'$q$) = 0, 'A ve comunicaciones de B';
end $$;
select tst.must_fail($$select app.record_contact_consent((select v from tst.ids where k = 'mario'), array['gestion_venta'], 'whatsapp', 'xx')$$,
  'A registra autorización en contacto de B');
select tst.must_fail($$insert into app.communications (org_id, contact_id, channel, kind, summary)
  select 'aaaaaaaa-0000-0000-0000-00000000000a', v, 'llamada', 'servicio', 'x' from tst.ids where k = 'mario'$$,
  'A registra comunicación sobre contacto de B');

-- Supresión borra los resúmenes
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
select app.anonymize_contact((select v from tst.ids where k = 'mario'), 'llamada', null);
do $$ begin
  assert tst.count($q$select 1 from app.communications where summary is not null and contact_id = (select v from tst.ids where k = 'mario')$q$) = 0,
    'Quedaron resúmenes de comunicaciones';
  assert tst.count($q$select 1 from app.contact_directory where id = (select v from tst.ids where k = 'mario')$q$) = 0, 'Suprimido sigue en el directorio';
end $$;
select tst.must_fail($$insert into app.communications (org_id, contact_id, channel, kind, summary)
  select 'bbbbbbbb-0000-0000-0000-00000000000b', v, 'llamada', 'servicio', 'x' from tst.ids where k = 'mario'$$,
  'comunicación a contacto suprimido');
reset role;

\echo '✔ 95_contactos: OK'
