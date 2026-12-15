-- =====================================================================
-- 0014 · Módulo de contactos: base de datos de personas y comunicaciones
--
-- 1. app.communications ahora guarda dirección (entrante/saliente), resumen y
--    lead asociado. Un mensaje 'comercial' registrado como enviado sigue
--    pasando por la guardia de Ley 2300 (canal autorizado, horario, 1/semana).
-- 2. Autorización a nivel de contacto (record_contact_consent); la del lead
--    queda como atajo.
-- 3. La supresión borra también los resúmenes de comunicaciones.
-- 4. contact_directory: lista con búsqueda, conteos y estado de autorización.
-- No hay importación masiva: cargar bases sin autorización de cada titular
-- infringe la Ley 1581.
-- =====================================================================

alter table app.communications
  add column if not exists direction text not null default 'saliente',
  add column if not exists summary   text,
  add column if not exists lead_id   uuid references app.leads(id) on delete set null;
alter table app.communications drop constraint if exists comm_direction_chk;
alter table app.communications add constraint comm_direction_chk check (direction in ('entrante','saliente'));
alter table app.communications drop constraint if exists comm_summary_len_chk;
alter table app.communications add constraint comm_summary_len_chk check (summary is null or length(summary) <= 2000);
create index if not exists ix_comm_contact on app.communications(contact_id, created_at desc);

-- No se registran comunicaciones de contactos suprimidos ni de otra org.
create or replace function app.trg_communications_contact_guard() returns trigger
language plpgsql as $$
begin
  if not exists (select 1 from app.contacts c where c.id = new.contact_id and c.org_id = new.org_id and c.deleted_at is null) then
    raise exception 'El contacto no existe o pidió suprimir sus datos' using errcode = 'P0001';
  end if;
  if new.lead_id is not null and not exists (select 1 from app.leads l where l.id = new.lead_id and l.contact_id = new.contact_id) then
    raise exception 'El lead no es de este contacto' using errcode = 'P0001';
  end if;
  if new.direction = 'entrante' then new.kind := 'solicitada_por_titular'; end if;
  return new;
end $$;
drop trigger if exists communications_contact_guard on app.communications;
create trigger communications_contact_guard before insert on app.communications
  for each row execute function app.trg_communications_contact_guard();

-- Autorización por contacto (misma lógica que la del lead).
create or replace function app.record_contact_consent(
  p_contact uuid, p_purposes text[], p_channel app.channel, p_evidence text)
returns uuid
language plpgsql security invoker set search_path = app, extensions, public, pg_temp as $$
declare
  c     app.contacts;
  v_doc uuid;
  v_id  uuid;
begin
  select * into c from app.contacts where id = p_contact;
  if not found or not exists (select 1 from app.my_writer_org_ids() w where w = c.org_id) then
    raise exception 'Contacto no encontrado o sin permiso' using errcode = '42501';
  end if;
  if c.deleted_at is not null then
    raise exception 'Este contacto pidió suprimir sus datos' using errcode = 'P0001';
  end if;
  if p_purposes is null or cardinality(p_purposes) = 0
     or not p_purposes <@ app.valid_consent_purposes()
     or not 'gestion_venta' = any(p_purposes) then
    raise exception 'Finalidades inválidas: gestion_venta es obligatoria' using errcode = '22023';
  end if;
  if coalesce(length(btrim(p_evidence)), 0) < 2 then
    raise exception 'Describe la evidencia: qué respondió el cliente y cuándo' using errcode = '22023';
  end if;
  select id into v_doc from app.current_legal_documents where kind = 'aviso_privacidad';
  if v_doc is null then
    raise exception 'No hay aviso de privacidad vigente cargado; no se puede registrar la autorización'
      using errcode = 'P1581';
  end if;
  insert into app.data_consents (org_id, contact_id, subject_role, policy_document_id, purposes, channel, evidence)
  values (c.org_id, c.id, 'lead', v_doc, p_purposes, p_channel,
          jsonb_build_object('texto', left(btrim(p_evidence), 2000),
                             'registrado_por', app.current_user_id(), 'metodo', 'registro_asesor'))
  returning id into v_id;
  if 'contacto_comercial' = any(p_purposes) then
    insert into app.contact_channel_authorizations (contact_id, channel, authorized, authorized_at, consent_id)
    values (c.id, p_channel, true, now(), v_id)
    on conflict (contact_id, channel) do update
      set authorized = true, authorized_at = now(), consent_id = excluded.consent_id;
  end if;
  return v_id;
end $$;
revoke all on function app.record_contact_consent(uuid, text[], app.channel, text) from public;
grant execute on function app.record_contact_consent(uuid, text[], app.channel, text) to authenticated;

create or replace function app.record_lead_consent(
  p_lead uuid, p_purposes text[], p_channel app.channel, p_evidence text)
returns uuid
language plpgsql security invoker set search_path = app, extensions, public, pg_temp as $$
declare l app.leads;
begin
  select * into l from app.leads where id = p_lead;
  if not found or not exists (select 1 from app.my_writer_org_ids() w where w = l.org_id) then
    raise exception 'Lead no encontrado o sin permiso' using errcode = '42501';
  end if;
  if l.anonymized_at is not null then
    raise exception 'Este lead fue anonimizado' using errcode = 'P0001';
  end if;
  return app.record_contact_consent(l.contact_id, p_purposes, p_channel, p_evidence);
end $$;

-- Supresión: ahora también borra los resúmenes de comunicaciones.
create or replace function app._anonymize_contact(p_contact uuid, p_kind text, p_channel app.channel, p_notes text)
returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  c    app.contacts;
  lid  uuid;
begin
  select * into c from app.contacts where id = p_contact for update;
  if not found or c.deleted_at is not null then return; end if;

  update app.contacts
     set full_name = null, phone_e164 = null, email = null, doc_type = null, doc_number = null,
         deleted_at = now()
   where id = p_contact;
  update app.data_consents set revoked_at = coalesce(revoked_at, now()), revoke_channel = coalesce(revoke_channel, p_channel)
   where contact_id = p_contact;
  update app.contact_channel_authorizations set authorized = false where contact_id = p_contact;
  update app.communications set summary = null where contact_id = p_contact;

  for lid in select id from app.leads where contact_id = p_contact loop
    update app.lead_activities set body = null where lead_id = lid and kind <> 'cambio_etapa';
    update app.leads
       set anonymized_at = now(), lost_reason = null, financing_entity = null,
           next_action_at = null, assigned_to = null
     where id = lid;
    -- Notas de tickets de trámite (migración 0011, si existe).
    if to_regprocedure('app.redact_ticket_notes_for_lead(uuid)') is not null then
      execute 'select app.redact_ticket_notes_for_lead($1)' using lid;
    end if;
  end loop;

  insert into app.data_subject_requests (org_id, contact_id, kind, channel, resolved_at, handled_by, notes)
  values (c.org_id, p_contact, p_kind, p_channel, now(), app.current_user_id(), left(p_notes, 1000));
end $$;
revoke all on function app._anonymize_contact(uuid, text, app.channel, text) from public, anon, authenticated;

-- Directorio de contactos (solo los de mis organizaciones, sin suprimidos).
create or replace view app.contact_directory with (security_invoker = true) as
select c.id, c.org_id, c.full_name, c.phone_e164, c.email::text as email, c.source, c.created_at,
       (select count(*) from app.leads l where l.contact_id = c.id and l.stage::text not in ('vendido','perdido')) as open_leads,
       (select count(*) from app.leads l where l.contact_id = c.id) as total_leads,
       greatest(
         (select max(coalesce(m.sent_at, m.created_at)) from app.communications m where m.contact_id = c.id),
         (select max(l.updated_at) from app.leads l where l.contact_id = c.id),
         c.created_at) as last_interaction_at,
       app.contact_has_purpose(c.id, 'gestion_venta')      as has_consent,
       app.contact_has_purpose(c.id, 'contacto_comercial') as can_market
  from app.contacts c
 where c.deleted_at is null;
grant select on app.contact_directory to authenticated;
