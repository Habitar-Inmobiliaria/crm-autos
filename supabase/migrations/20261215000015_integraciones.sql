-- =====================================================================
-- 0015 · Integraciones: Google Calendar (citas), correo y WhatsApp Cloud API
--
-- Depende de 0010 (leads) y 0014 (contactos: direction, summary, lead_id). Principios:
-- 1. Credenciales (refresh token de Google, token de WhatsApp) se guardan
--    CIFRADAS por la app (AES-GCM, llave en un secreto del Worker) y ningún
--    rol de usuario puede leer las columnas cifradas: solo service_role.
--    Ley 1581 art. 4 lit. g (seguridad) y política de datos de usuario de Google.
-- 2. Todo envío pasa por app.queue_message: la base decide si se puede enviar
--    (autorización del titular, ventana de 24 h de WhatsApp, Ley 2300) ANTES
--    de llamar al proveedor. La app nunca envía sin una fila aprobada aquí.
-- 3. Ley 2300 endurecida (art. 3): una vez hecho contacto comercial, no se
--    vuelve a contactar en la misma semana por NINGÚN canal (antes: por canal).
--    Lectura conservadora, pendiente de validar con abogado.
-- 4. Mensajes, asuntos, lugares y notas de cita son datos personales: se
--    borran cuando el titular pide supresión (trigger sobre contacts).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Ley 2300: límite semanal entre todos los canales
-- ---------------------------------------------------------------------
create or replace function app.commercial_contact_block_reason(
  p_contact uuid, p_channel app.channel, p_at timestamptz default now())
returns text language plpgsql stable as $$
declare
  t   timestamp := p_at at time zone 'America/Bogota';
  dow int := extract(isodow from t);
  hm  time := t::time;
  auth record;
begin
  select * into auth from app.contact_channel_authorizations
   where contact_id = p_contact and channel = p_channel;
  if not found or not auth.authorized then return 'canal_no_autorizado'; end if;
  if not exists (select 1 from app.data_consents c where c.contact_id = p_contact
                 and c.revoked_at is null and 'contacto_comercial' = any(c.purposes)) then
    return 'sin_autorizacion_habeas_data';
  end if;
  if auth.extended_hours_doc_id is null then
    if dow = 7 or exists (select 1 from app.holidays_co h where h.day = t::date) then return 'domingo_o_festivo'; end if;
    if dow = 6 and (hm < '08:00' or hm >= '15:00') then return 'fuera_de_horario_sabado'; end if;
    if dow between 1 and 5 and (hm < '07:00' or hm >= '19:00') then return 'fuera_de_horario'; end if;
  end if;
  -- Art. 3: no volver a contactar en la misma semana por diferentes canales,
  -- ni más de una vez el mismo día. Se aplica a cualquier canal.
  if exists (select 1 from app.communications m where m.contact_id = p_contact
             and m.kind = 'comercial' and m.sent_at is not null
             and coalesce(m.status, 'enviado') <> 'fallido'
             and m.sent_at > p_at - interval '7 days') then
    return 'limite_semanal';
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------
-- 2. Mensajes: columnas para conversación y estado
-- ---------------------------------------------------------------------
alter table app.communications
  add column if not exists lead_id    uuid references app.leads(id) on delete set null,
  add column if not exists direction  text not null default 'saliente',
  add column if not exists to_address text,
  add column if not exists subject    text,
  add column if not exists body       text,
  add column if not exists status     text not null default 'en_cola',
  add column if not exists error      text,
  add column if not exists status_at  timestamptz;

alter table app.communications drop constraint if exists comm_direction_chk;
alter table app.communications add constraint comm_direction_chk check (direction in ('saliente','entrante'));
alter table app.communications drop constraint if exists comm_status_chk;
alter table app.communications add constraint comm_status_chk
  check (status in ('en_cola','enviado','entregado','leido','fallido','recibido','registrado'));
create unique index if not exists ux_comm_provider on app.communications(channel, provider_msg_id) where provider_msg_id is not null;
create index if not exists ix_comm_contact on app.communications(contact_id, created_at desc);
create index if not exists ix_comm_lead on app.communications(lead_id, created_at desc);

-- Los usuarios pueden REGISTRAR a mano una comunicación que ya pasó (llamada,
-- WhatsApp desde el celular; módulo de contactos, 0014), pero no fingir un envío
-- por la plataforma: todo insert directo queda 'registrado', sin cuerpo ni id
-- del proveedor. Los envíos reales solo salen de queue_message (security definer,
-- corre como dueño) y del servidor. Nadie edita mensajes.
create or replace function app.trg_communications_manual() returns trigger
language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.status := 'registrado';
    new.provider_msg_id := null;
    new.template_code := null;
    new.body := null;
    new.subject := null;
    new.to_address := null;
    new.error := null;
  end if;
  return new;
end $$;
drop trigger if exists communications_manual on app.communications;
create trigger communications_manual before insert on app.communications
  for each row execute function app.trg_communications_manual();
drop policy if exists communications_update on app.communications;
revoke update, delete on app.communications from authenticated;

-- ---------------------------------------------------------------------
-- 3. Credenciales cifradas (solo service_role)
-- ---------------------------------------------------------------------
create table if not exists app.google_connections (
  user_id            uuid primary key references app.users(id) on delete cascade,
  google_email       text not null,
  scopes             text[] not null,
  refresh_token_enc  text not null,       -- 'v1.<iv>.<cifrado>' AES-GCM; la llave vive en el Worker
  connected_at       timestamptz not null default now(),
  last_used_at       timestamptz,
  last_error         text
);
alter table app.google_connections enable row level security;
alter table app.google_connections force row level security;
revoke all on app.google_connections from public, anon, authenticated;

create table if not exists app.whatsapp_accounts (
  org_id             uuid primary key references app.organizations(id),
  phone_number_id    text not null unique,
  waba_id            text not null,
  display_phone      text not null,
  access_token_enc   text not null,
  auto_reply         boolean not null default true,  -- aviso de privacidad + botones al primer mensaje
  connected_by       uuid references app.users(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  disabled_at        timestamptz
);
alter table app.whatsapp_accounts enable row level security;
alter table app.whatsapp_accounts force row level security;
revoke all on app.whatsapp_accounts from public, anon, authenticated;

-- Plantillas aprobadas por Meta (se sincronizan desde WhatsApp Manager).
create table if not exists app.whatsapp_templates (
  org_id        uuid not null references app.organizations(id),
  name          text not null,
  language      text not null,
  category      text not null check (category in ('marketing','utility','authentication')),
  body          text not null,
  param_count   int not null default 0 check (param_count between 0 and 10),
  status        text not null,
  synced_at     timestamptz not null default now(),
  primary key (org_id, name, language)
);
alter table app.whatsapp_templates enable row level security;
alter table app.whatsapp_templates force row level security;
grant select on app.whatsapp_templates to authenticated;
drop policy if exists wat_read on app.whatsapp_templates;
create policy wat_read on app.whatsapp_templates for select to authenticated
  using (org_id in (select app.my_org_ids()));

-- Lo que el panel puede saber de las integraciones, sin secretos.
create or replace function app.my_integrations(p_org uuid)
returns table (google_email text, google_connected_at timestamptz, google_error text,
               wa_display_phone text, wa_connected_at timestamptz, wa_auto_reply boolean, wa_disabled boolean)
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select g.google_email, g.connected_at, g.last_error,
         w.display_phone, w.created_at, w.auto_reply, w.disabled_at is not null
    from (select 1) one
    left join app.google_connections g on g.user_id = app.current_user_id()
    left join app.whatsapp_accounts w on w.org_id = p_org and p_org in (select app.my_org_ids())
$$;
revoke all on function app.my_integrations(uuid) from public;
grant execute on function app.my_integrations(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Citas
-- ---------------------------------------------------------------------
create table if not exists app.appointments (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references app.organizations(id),
  lead_id         uuid not null references app.leads(id) on delete cascade,
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  place           text,
  notes           text,
  status          text not null default 'programada'
                  check (status in ('programada','realizada','no_asistio','cancelada')),
  created_by      uuid references app.users(id) default app.current_user_id(),
  google_user_id  uuid references app.users(id),   -- en el calendario de quién quedó
  google_event_id text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (ends_at > starts_at and ends_at - starts_at <= interval '12 hours')
);
create index if not exists ix_appt_org on app.appointments(org_id, starts_at);
create index if not exists ix_appt_lead on app.appointments(lead_id);
alter table app.appointments enable row level security;
alter table app.appointments force row level security;
grant select, insert, update on app.appointments to authenticated;
drop policy if exists appt_read on app.appointments;
drop policy if exists appt_insert on app.appointments;
drop policy if exists appt_update on app.appointments;
create policy appt_read on app.appointments for select to authenticated
  using (org_id in (select app.my_org_ids()));
create policy appt_insert on app.appointments for insert to authenticated
  with check (org_id in (select app.my_writer_org_ids())
              and exists (select 1 from app.leads l where l.id = lead_id and l.org_id = appointments.org_id and l.anonymized_at is null));
create policy appt_update on app.appointments for update to authenticated
  using (org_id in (select app.my_writer_org_ids()))
  with check (org_id in (select app.my_writer_org_ids()));

create or replace function app.trg_appointments_log() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  f text := to_char(new.starts_at at time zone 'America/Bogota', 'DD/MM/YYYY HH24:MI');
begin
  if tg_op = 'INSERT' then
    insert into app.lead_activities (lead_id, kind, body, due_at, user_id)
    values (new.lead_id, 'cita', 'Cita agendada para el ' || f || coalesce(' en ' || nullif(btrim(new.place), ''), ''),
            new.starts_at, app.current_user_id());
  elsif new.status is distinct from old.status then
    insert into app.lead_activities (lead_id, kind, body, user_id)
    values (new.lead_id, 'cita', 'Cita del ' || f || ': ' || replace(new.status, '_', ' '), app.current_user_id());
  end if;
  return null;
end $$;
drop trigger if exists appointments_log on app.appointments;
create trigger appointments_log after insert or update of status on app.appointments
  for each row execute function app.trg_appointments_log();

create or replace function app.trg_appointments_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists appointments_touch on app.appointments;
create trigger appointments_touch before update on app.appointments
  for each row execute function app.trg_appointments_touch();

-- ---------------------------------------------------------------------
-- 5. Encolar un envío (lo llama la app con la sesión del usuario)
-- ---------------------------------------------------------------------
-- Devuelve la fila creada. Si la base no lo permite, lanza el motivo y NO hay envío.
-- WhatsApp sin plantilla solo dentro de las 24 h siguientes al último mensaje
-- del cliente (regla de Meta). Plantilla de marketing = mensaje comercial (Ley 2300).
create or replace function app.queue_message(
  p_lead uuid, p_channel app.channel, p_kind app.msg_kind,
  p_subject text default null, p_body text default null, p_template text default null, p_language text default null)
returns app.communications
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  l      app.leads;
  c      app.contacts;
  tpl    app.whatsapp_templates;
  v_kind app.msg_kind := p_kind;
  v_to   text;
  r      app.communications;
  window_open boolean;
begin
  select * into l from app.leads where id = p_lead;
  if not found or not exists (select 1 from app.my_writer_org_ids() w where w = l.org_id) then
    raise exception 'Lead no encontrado o sin permiso' using errcode = '42501';
  end if;
  if l.anonymized_at is not null then
    raise exception 'Este lead fue anonimizado' using errcode = 'P0001';
  end if;
  select * into c from app.contacts where id = l.contact_id;
  if c.deleted_at is not null then
    raise exception 'El titular pidió suprimir sus datos' using errcode = 'P0001';
  end if;
  if p_kind not in ('comercial','servicio','solicitada_por_titular') then
    raise exception 'Tipo de mensaje inválido' using errcode = '22023';
  end if;

  if p_channel = 'whatsapp' then
    if c.phone_e164 is null then raise exception 'El contacto no tiene celular' using errcode = '22023'; end if;
    if not exists (select 1 from app.whatsapp_accounts a where a.org_id = l.org_id and a.disabled_at is null) then
      raise exception 'Tu empresa aún no conecta la API de WhatsApp' using errcode = 'P0001';
    end if;
    v_to := c.phone_e164;
    window_open := exists (select 1 from app.communications m where m.contact_id = c.id and m.channel = 'whatsapp'
                            and m.direction = 'entrante' and m.created_at > now() - interval '24 hours');
    if p_template is null then
      if not window_open then
        raise exception 'Pasaron más de 24 horas desde el último mensaje del cliente: usa una plantilla aprobada'
          using errcode = 'P0001';
      end if;
      if coalesce(length(btrim(p_body)), 0) = 0 then raise exception 'Escribe el mensaje' using errcode = '22023'; end if;
      -- Respuesta dentro de una conversación que abrió el cliente.
      v_kind := case when p_kind = 'comercial' then 'comercial' else 'solicitada_por_titular' end;
    else
      select * into tpl from app.whatsapp_templates
       where org_id = l.org_id and name = p_template and language = coalesce(p_language, language) and status = 'APPROVED'
       limit 1;
      if not found then raise exception 'Plantilla no aprobada o no sincronizada' using errcode = '22023'; end if;
      if tpl.category = 'authentication' then raise exception 'Plantilla no permitida' using errcode = '22023'; end if;
      -- La categoría la fija Meta: marketing siempre es comercial.
      v_kind := case when tpl.category = 'marketing' then 'comercial' else 'servicio' end;
    end if;
    -- Fuera de una conversación abierta por el cliente se exige autorización (Ley 1581).
    if not window_open and not app.contact_has_purpose(c.id, 'gestion_venta') then
      raise exception 'Falta la autorización de datos del cliente' using errcode = 'P1581';
    end if;
  elsif p_channel = 'email' then
    if c.email is null then raise exception 'El contacto no tiene correo' using errcode = '22023'; end if;
    if coalesce(length(btrim(p_subject)), 0) = 0 or coalesce(length(btrim(p_body)), 0) = 0 then
      raise exception 'Escribe asunto y mensaje' using errcode = '22023';
    end if;
    if not app.contact_has_purpose(c.id, 'gestion_venta') then
      raise exception 'Falta la autorización de datos del cliente' using errcode = 'P1581';
    end if;
    v_to := c.email::text;
    if v_kind = 'solicitada_por_titular' then v_kind := 'servicio'; end if;
  else
    raise exception 'Canal no soportado' using errcode = '22023';
  end if;

  -- sent_at se fija aquí: el trigger communications_guard aplica la Ley 2300
  -- a los comerciales y aborta la transacción si toca bloquear.
  insert into app.communications (org_id, contact_id, lead_id, channel, kind, template_code, sent_by, sent_at,
                                  direction, to_address, subject, body, status)
  values (l.org_id, c.id, l.id, p_channel, v_kind,
          case when p_template is not null then p_template || ':' || coalesce(tpl.language, p_language) end,
          app.current_user_id(), now(), 'saliente', v_to,
          left(btrim(p_subject), 200),
          left(coalesce(btrim(p_body), tpl.body), 4000), 'en_cola')
  returning * into r;
  return r;
end $$;
revoke all on function app.queue_message(uuid, app.channel, app.msg_kind, text, text, text, text) from public;
grant execute on function app.queue_message(uuid, app.channel, app.msg_kind, text, text, text, text) to authenticated;

-- Resultado del proveedor (solo servidor).
create or replace function app.mark_message(p_id uuid, p_status text, p_provider_id text default null, p_error text default null)
returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  update app.communications
     set status = p_status,
         provider_msg_id = coalesce(p_provider_id, provider_msg_id),
         error = left(p_error, 500),
         status_at = now(),
         -- Un envío fallido no cuenta para el límite de la Ley 2300.
         sent_at = case when p_status = 'fallido' then null else sent_at end
   where id = p_id;
end $$;
revoke all on function app.mark_message(uuid, text, text, text) from public, anon, authenticated;
grant execute on function app.mark_message(uuid, text, text, text) to service_role;

-- Estados que reporta el webhook de Meta (sent, delivered, read, failed).
create or replace function app.update_message_status(p_provider_id text, p_status text, p_error text default null)
returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  rank_new int := array_position(array['en_cola','enviado','entregado','leido'], p_status);
begin
  update app.communications m
     set status = p_status, status_at = now(), error = coalesce(left(p_error, 500), m.error)
   where m.channel = 'whatsapp' and m.provider_msg_id = p_provider_id and m.direction = 'saliente'
     and (p_status = 'fallido' or coalesce(array_position(array['en_cola','enviado','entregado','leido'], m.status), 0) < rank_new);
end $$;
revoke all on function app.update_message_status(text, text, text) from public, anon, authenticated;
grant execute on function app.update_message_status(text, text, text) to service_role;

-- ---------------------------------------------------------------------
-- 6. WhatsApp entrante (solo servidor, desde el webhook)
-- ---------------------------------------------------------------------
create or replace function app.record_inbound_whatsapp(
  p_phone_number_id text, p_from text, p_name text, p_wamid text, p_body text, p_at timestamptz)
returns jsonb
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  v_org     uuid;
  v_contact uuid;
  v_lead    uuid;
  v_new     boolean := false;
  v_dup     boolean;
  v_prompt  boolean;
begin
  select org_id into v_org from app.whatsapp_accounts where phone_number_id = p_phone_number_id and disabled_at is null;
  if v_org is null then return jsonb_build_object('ok', false, 'reason', 'numero_no_registrado'); end if;
  if p_from !~ '^\+[1-9][0-9]{7,14}$' then return jsonb_build_object('ok', false, 'reason', 'telefono_invalido'); end if;

  select id into v_contact from app.contacts where org_id = v_org and phone_e164 = p_from and deleted_at is null;
  if v_contact is null then
    insert into app.contacts (org_id, full_name, phone_e164, source)
    values (v_org, nullif(left(btrim(p_name), 120), ''), p_from, 'whatsapp')
    returning id into v_contact;
    v_new := true;
  end if;

  select id into v_lead from app.leads
   where contact_id = v_contact and anonymized_at is null and stage::text not in ('vendido','perdido')
   order by updated_at desc limit 1;

  insert into app.communications (org_id, contact_id, lead_id, channel, kind, direction, body, status,
                                  provider_msg_id, created_at, status_at)
  values (v_org, v_contact, v_lead, 'whatsapp', 'solicitada_por_titular', 'entrante', left(p_body, 4000), 'recibido',
          p_wamid, coalesce(p_at, now()), now())
  on conflict (channel, provider_msg_id) where provider_msg_id is not null do nothing;
  v_dup := not found;

  -- ¿Mandar el aviso de privacidad con botones? Solo si no hay autorización
  -- y no se le mandó en las últimas 24 h (no insistir).
  v_prompt := not v_dup
    and (select auto_reply from app.whatsapp_accounts where org_id = v_org)
    and not app.contact_has_purpose(v_contact, 'gestion_venta')
    and not exists (select 1 from app.communications m where m.contact_id = v_contact and m.direction = 'saliente'
                     and m.template_code = 'aviso_privacidad' and m.created_at > now() - interval '24 hours');

  return jsonb_build_object('ok', true, 'duplicate', v_dup, 'org_id', v_org, 'contact_id', v_contact,
                            'lead_id', v_lead, 'new_contact', v_new, 'send_privacy_prompt', v_prompt);
end $$;
revoke all on function app.record_inbound_whatsapp(text, text, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function app.record_inbound_whatsapp(text, text, text, text, text, timestamptz) to service_role;

-- Registro de un envío automático (aviso de privacidad), sin usuario.
create or replace function app.log_system_whatsapp(p_contact uuid, p_code text, p_body text)
returns uuid
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare v_id uuid;
begin
  insert into app.communications (org_id, contact_id, lead_id, channel, kind, template_code, sent_at, direction,
                                  to_address, body, status)
  select c.org_id, c.id,
         (select id from app.leads l where l.contact_id = c.id and l.anonymized_at is null order by updated_at desc limit 1),
         'whatsapp', 'solicitada_por_titular', p_code, now(), 'saliente', c.phone_e164, left(p_body, 4000), 'en_cola'
    from app.contacts c where c.id = p_contact and c.deleted_at is null
  returning id into v_id;
  return v_id;
end $$;
revoke all on function app.log_system_whatsapp(uuid, text, text) from public, anon, authenticated;
grant execute on function app.log_system_whatsapp(uuid, text, text) to service_role;

-- Autorización dada con un botón de WhatsApp. La evidencia es el id del
-- mensaje de Meta (wamid) + el texto exacto del botón + la versión del aviso.
create or replace function app.record_whatsapp_consent(
  p_contact uuid, p_purposes text[], p_wamid text, p_button text)
returns uuid
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  c     app.contacts;
  v_doc uuid;
  v_id  uuid;
begin
  select * into c from app.contacts where id = p_contact and deleted_at is null;
  if not found then return null; end if;
  if not p_purposes <@ app.valid_consent_purposes() or not 'gestion_venta' = any(p_purposes) then
    raise exception 'Finalidades inválidas' using errcode = '22023';
  end if;
  select id into v_doc from app.current_legal_documents where kind = 'aviso_privacidad';
  if v_doc is null then
    raise exception 'No hay aviso de privacidad vigente' using errcode = 'P1581';
  end if;
  -- Idempotente: el mismo botón (wamid) no crea dos autorizaciones.
  select id into v_id from app.data_consents where contact_id = p_contact and evidence->>'wamid' = p_wamid;
  if v_id is not null then return v_id; end if;

  insert into app.data_consents (org_id, contact_id, subject_role, policy_document_id, purposes, channel, evidence)
  values (c.org_id, c.id, 'lead', v_doc, p_purposes, 'whatsapp',
          jsonb_build_object('metodo', 'boton_whatsapp', 'wamid', p_wamid, 'boton', left(p_button, 100)))
  returning id into v_id;
  if 'contacto_comercial' = any(p_purposes) then
    insert into app.contact_channel_authorizations (contact_id, channel, authorized, authorized_at, consent_id)
    values (c.id, 'whatsapp', true, now(), v_id)
    on conflict (contact_id, channel) do update set authorized = true, authorized_at = now(), consent_id = excluded.consent_id;
  end if;
  return v_id;
end $$;
revoke all on function app.record_whatsapp_consent(uuid, text[], text, text) from public, anon, authenticated;
grant execute on function app.record_whatsapp_consent(uuid, text[], text, text) to service_role;

-- "BAJA" / "STOP" / botón "No autorizo": deja de recibir mensajes comerciales
-- por WhatsApp (política de opt-out de Meta + revocatoria, art. 8 lit. e Ley 1581).
create or replace function app.whatsapp_opt_out(p_contact uuid, p_text text)
returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare c app.contacts;
begin
  select * into c from app.contacts where id = p_contact and deleted_at is null;
  if not found then return; end if;
  insert into app.contact_channel_authorizations (contact_id, channel, authorized, authorized_at)
  values (c.id, 'whatsapp', false, now())
  on conflict (contact_id, channel) do update set authorized = false;
  -- La autorización (data_consents) no se reescribe: es evidencia. El canal queda cerrado.
  insert into app.data_subject_requests (org_id, contact_id, kind, channel, resolved_at, notes)
  values (c.org_id, c.id, 'revocatoria', 'whatsapp', now(), 'Opt-out automático por WhatsApp: ' || left(p_text, 100));
end $$;
revoke all on function app.whatsapp_opt_out(uuid, text) from public, anon, authenticated;
grant execute on function app.whatsapp_opt_out(uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- 7. Bitácora: los mensajes enviados y recibidos aparecen en el lead
-- ---------------------------------------------------------------------
create or replace function app.trg_communications_log() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  v_kind text := case when new.channel = 'email' then 'correo' else new.channel::text end;
  v_text text;
begin
  if new.lead_id is null then return null; end if;
  if new.direction = 'entrante' and tg_op = 'INSERT' then
    if new.status = 'registrado' then return null; end if;   -- los registros manuales ya los ve el asesor
    v_text := 'Recibido: ' || coalesce(left(new.body, 280), '');
  elsif new.direction = 'saliente' and new.status = 'enviado'
        and (tg_op = 'INSERT' or old.status = 'en_cola') then
    v_text := 'Enviado' || case when new.kind = 'comercial' then ' (comercial)' else '' end || ': '
              || coalesce(new.subject || ' · ', '') || coalesce(left(new.body, 280), '');
  else
    return null;
  end if;
  insert into app.lead_activities (lead_id, kind, body, user_id) values (new.lead_id, v_kind, v_text, new.sent_by);
  return null;
end $$;
drop trigger if exists communications_log on app.communications;
create trigger communications_log after insert or update of status on app.communications
  for each row execute function app.trg_communications_log();

-- ---------------------------------------------------------------------
-- 8. Supresión: borrar contenido de mensajes y citas del titular
-- ---------------------------------------------------------------------
create or replace function app.trg_contacts_redact() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    update app.communications set body = null, subject = null, to_address = null, summary = null where contact_id = new.id;
    update app.appointments set notes = null, place = null
     where lead_id in (select id from app.leads where contact_id = new.id);
  end if;
  return null;
end $$;
drop trigger if exists contacts_redact on app.contacts;
create trigger contacts_redact after update of deleted_at on app.contacts
  for each row execute function app.trg_contacts_redact();

-- Vista de conversación para la ficha del lead (RLS del que consulta).
create or replace view app.contact_messages with (security_invoker = true) as
select m.id, m.org_id, m.contact_id, m.lead_id, m.channel, m.kind, m.direction, m.subject,
       coalesce(m.body, m.summary) as body,
       m.status, m.error, m.template_code, m.created_at, m.sent_at, u.full_name as sent_by_name
  from app.communications m
  left join app.users u on u.id = m.sent_by;
grant select on app.contact_messages to authenticated;
