-- =====================================================================
-- Tickets de trámites por vehículo (entrega 1: modelo de datos)
--
-- Un ticket hace SEGUIMIENTO de un trámite (traspaso, documentación,
-- peritaje, trámite de tránsito). La plataforma no radica, no paga y no
-- responde por el resultado del trámite: lo hacen las partes, su tramitador
-- o el perito. El texto del aviso vive en la UI y en los términos.
--
-- Reglas que cumple la base (no solo la pantalla):
--  1. Todo ticket es de un vehículo de MI organización. El lead debe ser de
--     mi organización y la co-venta debe tenerme como parte.
--  2. El responsable asignado es miembro de la organización.
--  3. No se resuelve con requisitos obligatorios pendientes, ni con ítems
--     "con soporte" marcados hechos sin archivo. Peritaje exige perito.
--  4. Documentos de trámite (cédulas, contratos, formularios) solo los ve
--     quien puede escribir (owner/admin con MFA, asesor). Solo lectura y
--     staff de la plataforma NO los ven (minimización, Ley 1581).
--  5. Bitácora append-only. Única excepción: redactar el texto de un
--     comentario cuando el titular pide supresión (Ley 1581 art. 8 y 15).
--  6. Al cerrar se fija la fecha hasta la que se conservan los soportes.
--
-- NOTA: no es asesoría legal. El plazo de conservación (10 años, Código de
-- Comercio art. 60 y Ley 962 de 2005 art. 28) debe confirmarlo el abogado.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Archivos: nuevo propósito para soportes de trámite
-- ---------------------------------------------------------------------
alter table app.files drop constraint if exists files_purpose_check;
alter table app.files add constraint files_purpose_check
  check (purpose in ('foto','video','peritaje','mandato','identidad','rut','camara_comercio',
                     'consulta_runt','documento_tramite'));

-- Los soportes de trámite contienen datos personales de terceros (comprador,
-- vendedor): solo roles que escriben. El resto de archivos, como antes.
drop policy if exists files_own on app.files;
create policy files_own on app.files for select to authenticated
  using (
    (purpose <> 'documento_tramite' and (org_id in (select app.my_org_ids()) or app.is_staff()))
    or (purpose = 'documento_tramite' and org_id in (select app.my_writer_org_ids()))
  );

-- ---------------------------------------------------------------------
-- 1. Tipos y plantillas
-- ---------------------------------------------------------------------
create type app.ticket_kind   as enum ('traspaso','documentacion','peritaje','tramite_transito','otro');
create type app.ticket_status as enum ('abierto','en_curso','esperando_tercero','resuelto','cancelado');

-- Plantillas globales versionadas. Cambiar una plantilla = nueva versión;
-- los tickets ya creados conservan sus ítems (copia al crear).
create table app.ticket_templates (
  id              serial primary key,
  code            text not null,                       -- 'traspaso_pn_pn'
  version         int  not null default 1,
  kind            app.ticket_kind not null,
  name            text not null,
  description     text,
  items           jsonb not null check (jsonb_typeof(items) = 'array'),
  -- [{ "label": "...", "hint": "...", "required": true, "needs_file": true }]
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (code, version)
);

-- ---------------------------------------------------------------------
-- 2. Tickets, ítems y bitácora
-- ---------------------------------------------------------------------
create table app.tickets (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references app.organizations(id),
  code            text not null,                       -- T-0001 (consecutivo por organización)
  kind            app.ticket_kind not null,
  title           text not null check (char_length(title) between 3 and 140),
  vehicle_id      uuid not null references app.vehicles(id),
  lead_id         uuid references app.leads(id),
  co_sale_id      uuid references app.co_sales(id),
  template_id     int references app.ticket_templates(id),
  status          app.ticket_status not null default 'abierto',
  assigned_to     uuid references app.users(id),
  due_on          date,
  -- Tercero que ejecuta el trámite (tramitador, perito, organismo). Sin cédulas:
  -- nombre comercial o razón social basta para el seguimiento.
  third_party_kind text check (third_party_kind in ('tramitador','perito','organismo_transito','notaria','otro')),
  third_party_name text check (char_length(third_party_name) <= 140),
  close_note      text check (char_length(close_note) <= 2000),
  closed_at       timestamptz,
  docs_retain_until date,                              -- conservar soportes hasta (se fija al cerrar)
  created_by      uuid references app.users(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (org_id, code)
);
create index ix_tickets_board   on app.tickets(org_id, status, due_on);
create index ix_tickets_vehicle on app.tickets(vehicle_id);
create index ix_tickets_lead    on app.tickets(lead_id) where lead_id is not null;

create table app.ticket_items (
  id              uuid primary key default gen_random_uuid(),
  ticket_id       uuid not null references app.tickets(id) on delete cascade,
  sort_order      int  not null default 0,
  label           text not null check (char_length(label) between 2 and 200),
  hint            text,
  required        boolean not null default false,
  needs_file      boolean not null default false,
  status          text not null default 'pendiente' check (status in ('pendiente','hecho','no_aplica')),
  file_id         uuid references app.files(id),
  note            text check (char_length(note) <= 1000),
  done_by         uuid references app.users(id),
  done_at         timestamptz,
  created_at      timestamptz not null default now(),
  check (not (required and status = 'no_aplica'))
);
create index ix_ticket_items on app.ticket_items(ticket_id, sort_order);

create table app.ticket_events (
  id              bigserial primary key,
  ticket_id       uuid not null references app.tickets(id),
  org_id          uuid not null references app.organizations(id),
  actor_user_id   uuid references app.users(id),
  event           text not null check (event in ('creado','estado','asignado','item','comentario','editado')),
  body            text check (char_length(body) <= 2000),   -- solo en 'comentario'
  payload         jsonb not null default '{}',
  redacted_at     timestamptz,
  created_at      timestamptz not null default now()
);
create index ix_ticket_events on app.ticket_events(ticket_id, id);

-- ---------------------------------------------------------------------
-- 3. Reglas de negocio
-- ---------------------------------------------------------------------
-- Plazo de conservación de soportes (PENDIENTE confirmar con abogado).
create or replace function app.ticket_docs_retention() returns interval
language sql immutable as $$ select interval '10 years' $$;

create or replace function app.trg_ticket_guard() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare n int;
begin
  -- Pertenencia de lo enlazado
  if tg_op = 'INSERT' or new.vehicle_id is distinct from old.vehicle_id then
    if not exists (select 1 from app.vehicles v where v.id = new.vehicle_id and v.org_id = new.org_id) then
      raise exception 'El vehículo no pertenece a esta organización' using errcode = '42501';
    end if;
  end if;
  if new.lead_id is not null and (tg_op = 'INSERT' or new.lead_id is distinct from old.lead_id)
     and not exists (select 1 from app.leads l where l.id = new.lead_id and l.org_id = new.org_id) then
    raise exception 'El lead no pertenece a esta organización' using errcode = '42501';
  end if;
  if new.co_sale_id is not null and (tg_op = 'INSERT' or new.co_sale_id is distinct from old.co_sale_id)
     and not exists (select 1 from app.co_sales s where s.id = new.co_sale_id
                     and new.org_id in (s.listing_org_id, s.buyer_org_id)
                     and s.vehicle_id = new.vehicle_id) then
    raise exception 'La co-venta no es de este vehículo o la organización no es parte' using errcode = '42501';
  end if;
  if new.assigned_to is not null and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to)
     and not exists (select 1 from app.memberships m where m.org_id = new.org_id and m.user_id = new.assigned_to
                     and m.role <> 'solo_lectura') then
    raise exception 'El responsable debe ser miembro de la organización con permiso de escritura';
  end if;

  if tg_op = 'INSERT' then
    if new.template_id is not null and not exists (
         select 1 from app.ticket_templates t where t.id = new.template_id and t.kind = new.kind and t.is_active) then
      raise exception 'La plantilla no corresponde al tipo de ticket';
    end if;
    -- Consecutivo por organización (con bloqueo para evitar duplicados)
    perform pg_advisory_xact_lock(hashtext('tickets:' || new.org_id::text));
    select coalesce(max(substring(code from 3)::int), 0) + 1 into n from app.tickets where org_id = new.org_id;
    new.code := 'T-' || lpad(n::text, 4, '0');
    new.created_by := app.current_user_id();
    new.status := 'abierto';
    new.closed_at := null; new.docs_retain_until := null;
  else
    if new.org_id <> old.org_id or new.code <> old.code or new.kind <> old.kind
       or new.created_by is distinct from old.created_by or new.template_id is distinct from old.template_id then
      raise exception 'Organización, código, tipo, plantilla y creador no se pueden cambiar';
    end if;
    if old.status in ('resuelto','cancelado') and new.status = old.status
       and (new.title, new.vehicle_id, new.lead_id, new.co_sale_id, new.assigned_to, new.due_on, new.third_party_kind, new.third_party_name)
           is distinct from (old.title, old.vehicle_id, old.lead_id, old.co_sale_id, old.assigned_to, old.due_on, old.third_party_kind, old.third_party_name) then
      raise exception 'El ticket está cerrado: reábrelo para editarlo';
    end if;
    if new.status = 'resuelto' and old.status <> 'resuelto' then
      if exists (select 1 from app.ticket_items i where i.ticket_id = new.id and i.required and i.status <> 'hecho') then
        raise exception 'Hay requisitos obligatorios pendientes' using errcode = 'P0001';
      end if;
      if exists (select 1 from app.ticket_items i where i.ticket_id = new.id and i.needs_file and i.status = 'hecho' and i.file_id is null) then
        raise exception 'Hay ítems marcados como hechos sin soporte adjunto';
      end if;
      if new.kind = 'peritaje' and (new.third_party_name is null or new.third_party_kind is distinct from 'perito') then
        raise exception 'Un peritaje debe indicar quién lo realizó (perito o empresa)';
      end if;
    end if;
    if new.status in ('resuelto','cancelado') and old.status not in ('resuelto','cancelado') then
      new.closed_at := now();
      new.docs_retain_until := (now() + app.ticket_docs_retention())::date;
    elsif new.status not in ('resuelto','cancelado') then
      new.closed_at := null;
      new.docs_retain_until := null;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger ticket_guard before insert or update on app.tickets
  for each row execute function app.trg_ticket_guard();

-- Al crear: copiar ítems de la plantilla y registrar el evento.
-- Al cambiar estado o responsable: registrar el evento.
create or replace function app.trg_ticket_after() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.template_id is not null then
      insert into app.ticket_items (ticket_id, sort_order, label, hint, required, needs_file)
      select new.id, (e.ord - 1)::int * 10, e.item->>'label', e.item->>'hint',
             coalesce((e.item->>'required')::boolean, false), coalesce((e.item->>'needs_file')::boolean, false)
        from app.ticket_templates t, jsonb_array_elements(t.items) with ordinality as e(item, ord)
       where t.id = new.template_id;
    end if;
    insert into app.ticket_events (ticket_id, org_id, actor_user_id, event, payload)
    values (new.id, new.org_id, app.current_user_id(), 'creado',
            jsonb_build_object('kind', new.kind, 'template_id', new.template_id));
  else
    if new.status <> old.status then
      insert into app.ticket_events (ticket_id, org_id, actor_user_id, event, payload)
      values (new.id, new.org_id, app.current_user_id(), 'estado',
              jsonb_build_object('from', old.status, 'to', new.status, 'close_note', new.close_note));
    end if;
    if new.assigned_to is distinct from old.assigned_to then
      insert into app.ticket_events (ticket_id, org_id, actor_user_id, event, payload)
      values (new.id, new.org_id, app.current_user_id(), 'asignado',
              jsonb_build_object('from', old.assigned_to, 'to', new.assigned_to));
    end if;
  end if;
  return new;
end $$;
create trigger ticket_after after insert or update on app.tickets
  for each row execute function app.trg_ticket_after();

-- Ítems: archivo de la misma organización y del tipo correcto; ticket abierto.
create or replace function app.trg_ticket_item_guard() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare t record; f record;
begin
  select org_id, status into t from app.tickets where id = coalesce(new.ticket_id, old.ticket_id);
  if t.status in ('resuelto','cancelado') then
    raise exception 'El ticket está cerrado: reábrelo para cambiar la lista';
  end if;
  if tg_op = 'DELETE' then
    if old.required then raise exception 'Los requisitos obligatorios de la plantilla no se eliminan'; end if;
    return old;
  end if;
  if tg_op = 'UPDATE' then
    if new.ticket_id <> old.ticket_id then raise exception 'No se puede mover un ítem a otro ticket'; end if;
    -- Lo que define la plantilla no se cambia para "aprobar" el ticket por la puerta de atrás.
    if (new.label, new.required, new.needs_file) is distinct from (old.label, old.required, old.needs_file) and old.required then
      raise exception 'Un requisito obligatorio no se puede reescribir ni volver opcional';
    end if;
  end if;
  if new.file_id is not null and (tg_op = 'INSERT' or new.file_id is distinct from old.file_id) then
    select org_id, purpose into f from app.files where id = new.file_id;
    if f.org_id is distinct from t.org_id then
      raise exception 'El archivo no pertenece a esta organización' using errcode = '42501';
    end if;
    if f.purpose not in ('documento_tramite','peritaje','consulta_runt','mandato') then
      raise exception 'El archivo no es un soporte de trámite';
    end if;
  end if;
  if new.status = 'hecho' and (tg_op = 'INSERT' or old.status <> 'hecho') then
    new.done_by := app.current_user_id(); new.done_at := now();
  elsif new.status <> 'hecho' then
    new.done_by := null; new.done_at := null;
  end if;
  if tg_op = 'UPDATE' and (new.status, new.file_id) is distinct from (old.status, old.file_id) then
    insert into app.ticket_events (ticket_id, org_id, actor_user_id, event, payload)
    values (new.ticket_id, t.org_id, app.current_user_id(), 'item',
            jsonb_build_object('item_id', new.id, 'label', new.label, 'status', new.status, 'file_id', new.file_id));
  end if;
  return new;
end $$;
create trigger ticket_item_guard before insert or update or delete on app.ticket_items
  for each row execute function app.trg_ticket_item_guard();

-- Bitácora: solo inserción. La única actualización permitida es redactar el
-- texto de un comentario (supresión pedida por el titular).
create or replace function app.trg_ticket_events_ro() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.body is null and new.redacted_at is not null and old.redacted_at is null
     and (new.id, new.ticket_id, new.org_id, new.actor_user_id, new.event, new.payload, new.created_at)
         is not distinct from (old.id, old.ticket_id, old.org_id, old.actor_user_id, old.event, old.payload, old.created_at) then
    return new;
  end if;
  raise exception 'Tabla de solo inserción: ticket_events';
end $$;
create trigger ticket_events_ro before update or delete on app.ticket_events
  for each row execute function app.trg_ticket_events_ro();

-- Comentarios: el autor es la sesión, la organización la del ticket.
create or replace function app.trg_ticket_event_insert() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  new.org_id := (select org_id from app.tickets where id = new.ticket_id);
  new.created_at := now();
  new.redacted_at := null;
  new.actor_user_id := app.current_user_id();   -- nunca lo pone el cliente
  return new;
end $$;
create trigger ticket_event_insert before insert on app.ticket_events
  for each row execute function app.trg_ticket_event_insert();

-- Supresión (Ley 1581): borra el texto de los comentarios de tickets ligados a
-- un lead. Los documentos de soporte NO se borran aquí: hay deber legal de
-- conservarlos (Ley 1581 art. 15 y Dec. 1377 de 2013, hoy DUR 1074/2015).
create or replace function app.redact_ticket_notes_for_lead(p_lead uuid) returns int
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare n int;
begin
  update app.ticket_events e set body = null, redacted_at = now()
   where e.event = 'comentario' and e.redacted_at is null
     and e.ticket_id in (select t.id from app.tickets t
                          where t.lead_id = p_lead and t.org_id in (select app.my_writer_org_ids()));
  get diagnostics n = row_count;
  return n;
end $$;

-- Auditoría general
create trigger audit_tickets after insert or update or delete on app.tickets
  for each row execute function app.trg_audit();

-- ---------------------------------------------------------------------
-- 4. Permisos y RLS (staff de la plataforma no ve tickets)
-- ---------------------------------------------------------------------
alter table app.ticket_templates enable row level security;
alter table app.ticket_templates force row level security;
alter table app.tickets          enable row level security;
alter table app.tickets          force row level security;
alter table app.ticket_items     enable row level security;
alter table app.ticket_items     force row level security;
alter table app.ticket_events    enable row level security;
alter table app.ticket_events    force row level security;

grant select on app.ticket_templates to authenticated;
create policy ttpl_read on app.ticket_templates for select to authenticated using (is_active);

grant select, insert,
      update (title, vehicle_id, lead_id, co_sale_id, status, assigned_to, due_on,
              third_party_kind, third_party_name, close_note)
  on app.tickets to authenticated;
create policy tickets_read on app.tickets for select to authenticated
  using (org_id in (select app.my_org_ids()));
create policy tickets_insert on app.tickets for insert to authenticated
  with check (org_id in (select app.my_writer_org_ids()));
create policy tickets_update on app.tickets for update to authenticated
  using (org_id in (select app.my_writer_org_ids())) with check (org_id in (select app.my_writer_org_ids()));

grant select, insert, delete, update (sort_order, label, hint, status, file_id, note) on app.ticket_items to authenticated;
create policy titems_read on app.ticket_items for select to authenticated
  using (exists (select 1 from app.tickets t where t.id = ticket_id and t.org_id in (select app.my_org_ids())));
create policy titems_write on app.ticket_items for insert to authenticated
  with check (exists (select 1 from app.tickets t where t.id = ticket_id and t.org_id in (select app.my_writer_org_ids())));
create policy titems_update on app.ticket_items for update to authenticated
  using (exists (select 1 from app.tickets t where t.id = ticket_id and t.org_id in (select app.my_writer_org_ids())))
  with check (exists (select 1 from app.tickets t where t.id = ticket_id and t.org_id in (select app.my_writer_org_ids())));
create policy titems_delete on app.ticket_items for delete to authenticated
  using (exists (select 1 from app.tickets t where t.id = ticket_id and t.org_id in (select app.my_writer_org_ids())));

grant select, insert (ticket_id, event, body) on app.ticket_events to authenticated;
grant usage on sequence app.ticket_events_id_seq to authenticated;
create policy tevents_read on app.ticket_events for select to authenticated
  using (org_id in (select app.my_org_ids()));
create policy tevents_comment on app.ticket_events for insert to authenticated
  with check (event = 'comentario' and body is not null
              and exists (select 1 from app.tickets t where t.id = ticket_id and t.org_id in (select app.my_writer_org_ids())));

grant execute on function app.redact_ticket_notes_for_lead(uuid) to authenticated;
revoke execute on function app.ticket_docs_retention() from public;

-- ---------------------------------------------------------------------
-- 5. Plantillas v1 (revisar con un tramitador de Armenia antes de lanzar)
-- ---------------------------------------------------------------------
insert into app.ticket_templates (code, version, kind, name, description, items) values
('traspaso', 1, 'traspaso', 'Traspaso de propiedad',
 'Seguimiento del traspaso ante el organismo de tránsito donde está matriculado el vehículo. Desde el 6 de febrero de 2026 ya no existe el traspaso a persona indeterminada: comprador y vendedor deben quedar identificados.',
 $j$[
  {"label":"Organismo de tránsito donde está matriculado el vehículo","hint":"El traspaso se radica allí, no donde vive el comprador.","required":true},
  {"label":"Vendedor y comprador inscritos y activos en el RUNT","hint":"Si un tramitador radica, también debe estar inscrito.","required":true},
  {"label":"Consulta RUNT del vehículo sin limitaciones, prenda ni embargo","hint":"Histórico vehicular RUNT o certificado de tradición del organismo.","required":true,"needs_file":true},
  {"label":"Prenda levantada e inscrita (si tenía)","hint":"Marca 'no aplica' si no había prenda. Verifica también el registro de garantías mobiliarias.","required":false,"needs_file":true},
  {"label":"Paz y salvo de multas (SIMIT) del vendedor","required":true,"needs_file":true},
  {"label":"Paz y salvo de multas (SIMIT) del comprador","required":true,"needs_file":true},
  {"label":"Impuesto vehicular al día","hint":"Paz y salvo del departamento de matrícula.","required":true,"needs_file":true},
  {"label":"SOAT vigente","required":true},
  {"label":"Revisión técnico-mecánica vigente","hint":"Marca 'hecho' con nota si el vehículo aún no está obligado por su antigüedad.","required":true},
  {"label":"Contrato de compraventa firmado, con improntas o certificación de identificación","required":true,"needs_file":true},
  {"label":"Formulario de solicitud de trámite firmado por vendedor y comprador","required":true,"needs_file":true},
  {"label":"Retención en la fuente pagada (si aplica)","hint":"Depende de quién vende. Confírmalo con el contador o el organismo de tránsito.","required":false,"needs_file":true},
  {"label":"Derechos de trámite pagados","required":true,"needs_file":true},
  {"label":"Radicado ante el organismo de tránsito","hint":"Anota el número de radicado.","required":true},
  {"label":"Licencia de tránsito a nombre del comprador","hint":"Este es el cierre real del traspaso.","required":true,"needs_file":true}
 ]$j$::jsonb),
('documentacion_ingreso', 1, 'documentacion', 'Documentación de ingreso al inventario',
 'Soportes para recibir un vehículo en consignación o compra y poder publicarlo.',
 $j$[
  {"label":"Mandato de venta o soporte de propiedad firmado","hint":"Se sube desde la ficha del vehículo; aquí solo se confirma.","required":true},
  {"label":"Autorización del propietario para tratar sus datos","hint":"Debe constar en el mandato o en documento aparte.","required":true,"needs_file":true},
  {"label":"Copia de la licencia de tránsito","required":true,"needs_file":true},
  {"label":"Consulta RUNT del vehículo","required":true,"needs_file":true},
  {"label":"Consulta SIMIT del propietario","required":true,"needs_file":true},
  {"label":"SOAT y revisión técnico-mecánica","required":false},
  {"label":"Impuesto vehicular de los últimos años","required":false,"needs_file":true},
  {"label":"Llaves, duplicado y manuales recibidos","required":false}
 ]$j$::jsonb),
('peritaje', 1, 'peritaje', 'Peritaje de un tercero',
 'El informe es responsabilidad de quien lo emite (CDA o empresa de peritaje). La plataforma solo lo guarda y lo comparte.',
 $j$[
  {"label":"Perito o empresa elegida","hint":"Nombre y NIT en el campo de tercero del ticket.","required":true},
  {"label":"Propietario autorizó la inspección","required":true},
  {"label":"Cita de peritaje agendada","required":false},
  {"label":"Informe de peritaje recibido","hint":"PDF firmado por el perito, con fecha y alcance.","required":true,"needs_file":true},
  {"label":"Alcance y fecha del informe revisados","hint":"Qué revisó y qué no. Un informe viejo no describe el estado actual.","required":true},
  {"label":"Informe compartido con el comprador como documento de tercero","required":false}
 ]$j$::jsonb),
('tramite_transito', 1, 'tramite_transito', 'Otro trámite de tránsito',
 'Levantamiento de prenda, duplicado de licencia, cambio de color, traslado de cuenta, etc.',
 $j$[
  {"label":"Trámite y organismo identificados","hint":"Escribe en la nota cuál trámite y ante quién.","required":true},
  {"label":"Requisitos confirmados con el organismo","required":true},
  {"label":"Pagos realizados","required":false,"needs_file":true},
  {"label":"Radicado","hint":"Anota el número.","required":true},
  {"label":"Resultado recibido","required":true,"needs_file":true}
 ]$j$::jsonb);
