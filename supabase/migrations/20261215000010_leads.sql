-- =====================================================================
-- 0010 · Módulo de leads con embudo
--
-- 1. Etapas acordadas con el negocio (15 dic 2026):
--    nuevo → contactado → buscando (Buscándole carro) → cita → negociacion
--    → financiacion → separado → vendido | perdido. Se pueden saltar etapas.
-- 2. Reglas por etapa en la base (no solo en la UI):
--    · buscando     exige criterios (wants) y fecha de seguimiento.
--    · financiacion exige autorización vigente con la finalidad
--                   'compartir_con_financiera' (Ley 1581: finalidad expresa).
--                   Solo se guarda entidad, estado y monto; nunca puntajes ni
--                   reportes de centrales de riesgo (Ley 1266).
--    · perdido      exige motivo.
-- 3. Autorización de datos del lead (Ley 1581 + Decreto 1377, hoy en el DUR
--    1074/2015): se registra contra el aviso de privacidad vigente. Si no hay
--    aviso cargado, no se puede registrar autorización (falla cerrada) y los
--    mensajes comerciales siguen bloqueados por commercial_contact_block_reason.
-- 4. Supresión y retención: anonymize_contact borra los datos del titular y
--    deja constancia en data_subject_requests (plazos art. 14-15 Ley 1581).
--    apply_lead_retention anonimiza por inactividad (plazos por confirmar con
--    abogado; la programación con pg_cron va en supabase/manual).
--
-- Nota: ALTER TYPE ... ADD VALUE no se puede usar en la misma transacción.
-- Por eso en este archivo los valores nuevos solo aparecen como texto dentro
-- de funciones plpgsql (se resuelven al ejecutar, no al crear).
-- =====================================================================

alter type app.lead_stage add value if not exists 'buscando' after 'contactado';
alter type app.lead_stage add value if not exists 'financiacion' after 'negociacion';

-- ---------------------------------------------------------------------
-- 1. Columnas nuevas
-- ---------------------------------------------------------------------
alter table app.leads
  add column if not exists stage_changed_at   timestamptz not null default now(),
  add column if not exists next_action_at     timestamptz,
  add column if not exists financing_entity   text,
  add column if not exists financing_status   text,
  add column if not exists financing_amount_cop bigint,
  add column if not exists sold_price_cop     bigint,
  add column if not exists anonymized_at      timestamptz;

alter table app.leads drop constraint if exists leads_financing_status_chk;
alter table app.leads add constraint leads_financing_status_chk
  check (financing_status is null or financing_status in ('por_radicar','radicada','aprobada','negada','desistida'));
alter table app.leads drop constraint if exists leads_financing_amount_chk;
alter table app.leads add constraint leads_financing_amount_chk
  check (financing_amount_cop is null or financing_amount_cop > 0);

alter table app.leads drop constraint if exists leads_sold_price_chk;
alter table app.leads add constraint leads_sold_price_chk check (sold_price_cop is null or sold_price_cop > 0);

-- Historial estructurado de etapas (para métricas de conversión; sin datos personales).
create table if not exists app.lead_stage_events (
  id          bigserial primary key,
  lead_id     uuid not null references app.leads(id) on delete cascade,
  org_id      uuid not null references app.organizations(id),
  from_stage  app.lead_stage,
  to_stage    app.lead_stage not null,
  user_id     uuid references app.users(id),
  changed_at  timestamptz not null default now()
);
create index if not exists ix_lead_stage_events on app.lead_stage_events(org_id, changed_at);
alter table app.lead_stage_events enable row level security;
alter table app.lead_stage_events force row level security;
grant select on app.lead_stage_events to authenticated;
drop policy if exists lse_read on app.lead_stage_events;
create policy lse_read on app.lead_stage_events for select to authenticated
  using (org_id in (select app.my_org_ids()));

create index if not exists ix_leads_contact on app.leads(contact_id);
create index if not exists ix_leads_followup on app.leads(org_id, next_action_at) where anonymized_at is null;

-- Finalidades válidas de una autorización (las que se muestran al titular).
create or replace function app.valid_consent_purposes() returns text[]
language sql immutable as $$
  select array['gestion_venta','contacto_comercial','compartir_con_aliados','compartir_con_financiera']
$$;

-- ¿El contacto tiene autorización vigente para esta finalidad?
create or replace function app.contact_has_purpose(p_contact uuid, p_purpose text) returns boolean
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select exists (select 1 from app.data_consents c
                  where c.contact_id = p_contact and c.revoked_at is null and p_purpose = any(c.purposes))
$$;
revoke all on function app.contact_has_purpose(uuid, text) from public;
grant execute on function app.contact_has_purpose(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 2. Guardia de etapas y bitácora automática
-- ---------------------------------------------------------------------
create or replace function app.trg_leads_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.anonymized_at is not null then
    raise exception 'Este lead fue anonimizado y no se puede modificar' using errcode = 'P0001';
  end if;
  if new.anonymized_at is not null then
    return new;            -- la anonimización no pasa por las reglas de etapa
  end if;
  if tg_op = 'INSERT' and exists (select 1 from app.contacts c where c.id = new.contact_id and c.deleted_at is not null) then
    raise exception 'El titular pidió suprimir sus datos' using errcode = 'P0001';
  end if;

  if tg_op = 'INSERT' or new.stage is distinct from old.stage then
    new.stage_changed_at := now();
    if new.stage::text = 'perdido' and coalesce(btrim(new.lost_reason), '') = '' then
      raise exception 'Indica por qué se perdió el lead' using errcode = 'P0001';
    end if;
    if new.stage::text = 'buscando' then
      if new.wants is null or new.wants = '{}'::jsonb then
        raise exception 'Registra qué carro busca el cliente antes de pasarlo a Buscándole carro' using errcode = 'P0001';
      end if;
      if new.next_action_at is null then
        raise exception 'Fija una fecha de seguimiento para Buscándole carro' using errcode = 'P0001';
      end if;
    end if;
    if new.stage::text = 'financiacion' and not app.contact_has_purpose(new.contact_id, 'compartir_con_financiera') then
      raise exception 'Falta la autorización del cliente para compartir sus datos con entidades de financiación'
        using errcode = 'P1581';
    end if;
  end if;

  if new.stage::text <> 'perdido' then new.lost_reason := null; end if;
  if new.stage::text <> 'vendido' then new.sold_price_cop := null; end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists leads_guard on app.leads;
create trigger leads_guard before insert or update on app.leads
  for each row execute function app.trg_leads_guard();

create or replace function app.trg_leads_log_stage() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if new.anonymized_at is null and (tg_op = 'INSERT' or new.stage is distinct from old.stage) then
    insert into app.lead_activities (lead_id, kind, body, user_id)
    values (new.id, 'cambio_etapa',
            case when tg_op = 'INSERT' then new.stage::text else old.stage::text || ' → ' || new.stage::text end,
            app.current_user_id());
    insert into app.lead_stage_events (lead_id, org_id, from_stage, to_stage, user_id)
    values (new.id, new.org_id, case when tg_op = 'UPDATE' then old.stage end, new.stage, app.current_user_id());
  end if;
  return null;
end $$;

drop trigger if exists leads_log_stage on app.leads;
create trigger leads_log_stage after insert or update of stage on app.leads
  for each row execute function app.trg_leads_log_stage();

-- Actividad nueva = el lead sigue vivo (cuenta para la retención).
create or replace function app.trg_lead_activity_touch() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if new.kind <> 'cambio_etapa' then
    update app.leads set updated_at = now() where id = new.lead_id and anonymized_at is null;
  end if;
  return null;
end $$;

drop trigger if exists lead_activity_touch on app.lead_activities;
create trigger lead_activity_touch after insert on app.lead_activities
  for each row execute function app.trg_lead_activity_touch();

-- Las actividades solo las escribe quien puede escribir en la org (antes: cualquier miembro).
drop policy if exists lead_act_own on app.lead_activities;
drop policy if exists lead_act_read on app.lead_activities;
drop policy if exists lead_act_insert on app.lead_activities;
drop policy if exists lead_act_update on app.lead_activities;
create policy lead_act_read on app.lead_activities for select to authenticated
  using (exists (select 1 from app.leads l where l.id = lead_id and l.org_id in (select app.my_org_ids())));
create policy lead_act_insert on app.lead_activities for insert to authenticated
  with check (exists (select 1 from app.leads l where l.id = lead_id and l.org_id in (select app.my_writer_org_ids()))
              and user_id = app.current_user_id() and kind in ('nota','llamada','cita','tarea'));
create policy lead_act_update on app.lead_activities for update to authenticated
  using (exists (select 1 from app.leads l where l.id = lead_id and l.org_id in (select app.my_writer_org_ids())))
  with check (exists (select 1 from app.leads l where l.id = lead_id and l.org_id in (select app.my_writer_org_ids())));

-- ---------------------------------------------------------------------
-- 3. Crear lead (desde WhatsApp, llamada o registro manual)
-- ---------------------------------------------------------------------
-- Reutiliza el contacto por teléfono y, si ya hay un lead abierto del mismo
-- contacto por el mismo carro, devuelve ese en vez de duplicar.
create or replace function app.create_lead(
  p_org uuid, p_full_name text, p_phone text, p_source app.channel,
  p_vehicle uuid default null, p_share_code text default null, p_note text default null)
returns uuid
language plpgsql security invoker set search_path = app, extensions, public, pg_temp as $$
declare
  v_contact uuid;
  v_link    uuid;
  v_vehicle uuid := p_vehicle;
  v_lead    uuid;
begin
  if p_org is null or not exists (select 1 from app.my_writer_org_ids() w where w = p_org) then
    raise exception 'Tu rol no permite crear leads' using errcode = '42501';
  end if;
  if p_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Teléfono inválido: usa formato internacional, ej. +573001234567' using errcode = '22023';
  end if;

  if p_share_code is not null then
    select id, coalesce(v_vehicle, vehicle_id) into v_link, v_vehicle
      from app.share_links where code = upper(p_share_code) and shared_by_org = p_org;
  end if;
  if v_vehicle is not null
     and not exists (select 1 from app.vehicles v where v.id = v_vehicle and v.org_id = p_org)
     and not exists (select 1 from app.network_vehicles n where n.id = v_vehicle) then
    raise exception 'Ese vehículo no está en tu inventario ni en tu red' using errcode = '42501';
  end if;

  select id into v_contact from app.contacts
   where org_id = p_org and phone_e164 = p_phone and deleted_at is null;
  if v_contact is null then
    insert into app.contacts (org_id, full_name, phone_e164, source, created_by)
    values (p_org, nullif(btrim(p_full_name), ''), p_phone, p_source, app.current_user_id())
    returning id into v_contact;
  elsif nullif(btrim(p_full_name), '') is not null then
    update app.contacts set full_name = btrim(p_full_name) where id = v_contact and full_name is null;
  end if;

  select id into v_lead from app.leads
   where contact_id = v_contact and anonymized_at is null
     and stage::text not in ('vendido','perdido')
     and vehicle_id is not distinct from v_vehicle
   limit 1;
  if v_lead is null then
    insert into app.leads (org_id, contact_id, vehicle_id, share_link_id, assigned_to)
    values (p_org, v_contact, v_vehicle, v_link, app.current_user_id())
    returning id into v_lead;
  end if;

  if nullif(btrim(p_note), '') is not null then
    insert into app.lead_activities (lead_id, kind, body, user_id)
    values (v_lead, 'nota', btrim(p_note), app.current_user_id());
  end if;
  return v_lead;
end $$;
revoke all on function app.create_lead(uuid, text, text, app.channel, uuid, text, text) from public;
grant execute on function app.create_lead(uuid, text, text, app.channel, uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Autorización del titular (Habeas Data) y canales (Ley 2300)
-- ---------------------------------------------------------------------
create or replace function app.record_lead_consent(
  p_lead uuid, p_purposes text[], p_channel app.channel, p_evidence text)
returns uuid
language plpgsql security invoker set search_path = app, extensions, public, pg_temp as $$
declare
  l      app.leads;
  v_doc  uuid;
  v_id   uuid;
begin
  select * into l from app.leads where id = p_lead;
  if not found or not exists (select 1 from app.my_writer_org_ids() w where w = l.org_id) then
    raise exception 'Lead no encontrado o sin permiso' using errcode = '42501';
  end if;
  if l.anonymized_at is not null then
    raise exception 'Este lead fue anonimizado' using errcode = 'P0001';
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
  values (l.org_id, l.contact_id, 'lead', v_doc, p_purposes, p_channel,
          jsonb_build_object('texto', left(btrim(p_evidence), 2000),
                             'registrado_por', app.current_user_id(),
                             'metodo', 'registro_asesor'))
  returning id into v_id;

  if 'contacto_comercial' = any(p_purposes) then
    insert into app.contact_channel_authorizations (contact_id, channel, authorized, authorized_at, consent_id)
    values (l.contact_id, p_channel, true, now(), v_id)
    on conflict (contact_id, channel) do update
      set authorized = true, authorized_at = now(), consent_id = excluded.consent_id;
  end if;
  return v_id;
end $$;
revoke all on function app.record_lead_consent(uuid, text[], app.channel, text) from public;
grant execute on function app.record_lead_consent(uuid, text[], app.channel, text) to authenticated;

-- Revocatoria (el titular puede revocar en cualquier momento, art. 8 lit. e).
create or replace function app.revoke_contact_consents(p_contact uuid, p_channel app.channel)
returns int
language plpgsql security invoker set search_path = app, extensions, public, pg_temp as $$
declare n int;
begin
  if not exists (select 1 from app.contacts c where c.id = p_contact and c.org_id in (select app.my_writer_org_ids())) then
    raise exception 'Contacto no encontrado o sin permiso' using errcode = '42501';
  end if;
  update app.data_consents set revoked_at = now(), revoke_channel = p_channel
   where contact_id = p_contact and revoked_at is null;
  get diagnostics n = row_count;
  update app.contact_channel_authorizations set authorized = false where contact_id = p_contact;
  return n;
end $$;
revoke all on function app.revoke_contact_consents(uuid, app.channel) from public;
grant execute on function app.revoke_contact_consents(uuid, app.channel) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Solicitudes del titular y supresión
-- ---------------------------------------------------------------------
create table if not exists app.data_subject_requests (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references app.organizations(id),
  contact_id    uuid references app.contacts(id),
  kind          text not null check (kind in ('consulta','reclamo','supresion','revocatoria','retencion')),
  channel       app.channel,
  received_at   timestamptz not null default now(),
  resolved_at   timestamptz,
  handled_by    uuid references app.users(id),
  notes         text,
  created_at    timestamptz not null default now()
);
create index if not exists ix_dsr_org on app.data_subject_requests(org_id, received_at desc);
alter table app.data_subject_requests enable row level security;
alter table app.data_subject_requests force row level security;
grant select on app.data_subject_requests to authenticated;
drop policy if exists dsr_read on app.data_subject_requests;
create policy dsr_read on app.data_subject_requests for select to authenticated
  using (org_id in (select app.my_org_ids()));

-- Núcleo de anonimización, sin chequeo de permisos: solo lo llaman funciones.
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

-- Supresión pedida por el titular (art. 8 lit. e y art. 15 Ley 1581).
create or replace function app.anonymize_contact(p_contact uuid, p_channel app.channel, p_notes text default null)
returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if not exists (select 1 from app.contacts c where c.id = p_contact and c.org_id in (select app.my_writer_org_ids())) then
    raise exception 'Contacto no encontrado o sin permiso' using errcode = '42501';
  end if;
  perform app._anonymize_contact(p_contact, 'supresion', p_channel, p_notes);
end $$;
revoke all on function app.anonymize_contact(uuid, app.channel, text) from public;
grant execute on function app.anonymize_contact(uuid, app.channel, text) to authenticated;

-- Retención: anonimiza contactos cuyos leads llevan inactivos más del plazo.
-- Vendidos: p_sold_months desde que se vendió. Resto: p_idle_months sin actividad.
-- Plazos por defecto (12 / 24 meses) PENDIENTES de validación con abogado.
create or replace function app.apply_lead_retention(p_idle_months int default 12, p_sold_months int default 24)
returns int
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  cid uuid;
  n   int := 0;
begin
  for cid in
    select c.id from app.contacts c
     where c.deleted_at is null
       and c.created_at < now() - make_interval(months => p_idle_months)
       and not exists (
         select 1 from app.leads l
          where l.contact_id = c.id and l.anonymized_at is null
            and ((l.stage::text = 'vendido' and l.stage_changed_at >= now() - make_interval(months => p_sold_months))
              or (l.stage::text <> 'vendido' and l.updated_at >= now() - make_interval(months => p_idle_months))))
       -- No se borra a quien tiene un proceso de co-venta o propietario de vehículo: otra base legal.
       and not exists (select 1 from app.data_consents d
                        where d.contact_id = c.id and d.subject_role <> 'lead' and d.revoked_at is null)
  loop
    perform app._anonymize_contact(cid, 'retencion', null, 'Plazo de retención cumplido');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.apply_lead_retention(int, int) from public, anon, authenticated;
grant execute on function app.apply_lead_retention(int, int) to service_role;

-- ---------------------------------------------------------------------
-- 6. Tablero: una fila por lead con lo necesario para la tarjeta
-- ---------------------------------------------------------------------
create or replace view app.lead_board with (security_invoker = true) as
select l.id, l.org_id, l.stage, l.stage_changed_at, l.next_action_at, l.updated_at, l.created_at,
       l.vehicle_id, l.wants, l.assigned_to, l.financing_status,
       c.full_name as contact_name, c.phone_e164 as contact_phone, c.source,
       u.full_name as assigned_name,
       coalesce(own.model_year, net.model_year) as vehicle_year,
       coalesce(own.price_cop, net.price_cop)   as vehicle_price_cop,
       coalesce(own.version_id, net.version_id) as vehicle_version_id,
       (own.id is null and net.id is not null)  as vehicle_from_network,
       app.contact_has_purpose(l.contact_id, 'gestion_venta')      as has_consent,
       app.contact_has_purpose(l.contact_id, 'contacto_comercial') as can_market
  from app.leads l
  join app.contacts c on c.id = l.contact_id
  left join app.users u on u.id = l.assigned_to
  left join app.vehicles own on own.id = l.vehicle_id and own.org_id = l.org_id
  left join app.network_vehicles net on net.id = l.vehicle_id and own.id is null
 where l.anonymized_at is null;
grant select on app.lead_board to authenticated;
