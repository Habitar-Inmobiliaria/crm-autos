-- Migración base: copia fiel de crm-autos/db/schema.sql v0.1 (09/12/2026).
-- No editar: los cambios van en migraciones posteriores.
-- =====================================================================
-- [MARCA] · CRM + red de aliados para vehículos usados (Colombia)
-- Esquema PostgreSQL 15+ multi-tenant (compatible con Supabase)
-- Versión 0.1 · 09/12/2026 · Ciudad de arranque: Armenia (Quindío)
--
-- Principios:
--  1. Multi-tenant por organización (org_id) con Row Level Security.
--  2. Dato verificado vs. declarado: cada hecho legal del vehículo guarda
--     fuente, fecha y consulta que lo respalda (Ley 1480 art. 23: info veraz).
--  3. Habeas Data (Ley 1581/2012, Dec. 1377/2013): autorizaciones con
--     evidencia, versión de política, finalidad y revocatoria.
--  4. Portal de contacto (Ley 1480 art. 53): identificación obligatoria y
--     verificada de cada oferente antes de publicar.
--  5. Contacto comercial (Ley 2300/2023): canales autorizados, horarios,
--     frecuencia y bitácora de envíos; bloqueo en base de datos.
--  6. Co-ventas con bitácora append-only encadenada por hash (prueba).
--  7. La plataforma NO mueve dinero de las transacciones de vehículos.
--
-- NOTA: no es asesoría legal. Validar reglas con abogado antes de producción.
-- =====================================================================

create extension if not exists pgcrypto;
create extension if not exists citext;
create extension if not exists btree_gist;

create schema if not exists app;

-- ---------------------------------------------------------------------
-- 0. Tipos
-- ---------------------------------------------------------------------
create type app.org_kind        as enum ('compraventa','comisionista','concesionario_usados','plataforma');
create type app.member_role     as enum ('owner','admin','asesor','solo_lectura');
create type app.kyc_status      as enum ('pendiente','en_revision','verificado','rechazado','suspendido');
create type app.doc_type        as enum ('CC','CE','NIT','PAS','PPT');
create type app.vehicle_status  as enum ('borrador','disponible','separado','vendido','retirado','bloqueado');
create type app.visibility      as enum ('privada','red','publica');
create type app.fact_source     as enum ('verificado','declarado','documento');
create type app.channel         as enum ('whatsapp','sms','email','llamada','presencial','web');
create type app.msg_kind        as enum ('comercial','servicio','solicitada_por_titular','transaccional');
create type app.lead_stage      as enum ('nuevo','contactado','cita','negociacion','separado','vendido','perdido');
create type app.co_sale_status  as enum ('borrador','propuesta','aceptada','rechazada','vencida','cerrada','comision_pagada','en_disputa','cancelada');
create type app.legal_doc_kind  as enum ('terminos_saas','politica_datos','aviso_privacidad','contrato_transmision','contrato_red_aliados','autorizacion_horario_extendido');
create type app.report_status   as enum ('abierto','en_revision','retirado','desestimado');

-- ---------------------------------------------------------------------
-- 1. Organizaciones (tenants), usuarios y membresías
-- ---------------------------------------------------------------------
create table app.organizations (
  id              uuid primary key default gen_random_uuid(),
  kind            app.org_kind not null,
  display_name    text not null,
  slug            citext unique not null,             -- subdominio: slug.[marca].co
  city_code       text not null default '63001',      -- DIVIPOLA Armenia
  plan_code       text,
  kyc_status      app.kyc_status not null default 'pendiente',
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);

-- Identificación del oferente (Ley 1480 art. 53). Se exige antes de publicar.
create table app.org_identity (
  org_id          uuid primary key references app.organizations(id) on delete restrict,
  legal_name      text not null,                       -- nombre o razón social
  doc_type        app.doc_type not null,
  doc_number      text not null,
  address         text not null,
  city_code       text not null,
  phone           text not null,
  email           citext not null,
  rut_file_id     uuid,                                -- app.files
  chamber_cert_file_id uuid,                           -- cámara de comercio (si aplica)
  chamber_cert_date date,                              -- vigencia: renovar cada 90 días
  id_doc_file_id  uuid,
  verified_at     timestamptz,
  verified_by     uuid,                                -- usuario de la plataforma
  rejection_note  text,
  updated_at      timestamptz not null default now(),
  unique (doc_type, doc_number)
);

create table app.users (
  id              uuid primary key,                    -- = auth.users.id en Supabase
  full_name       text not null,
  email           citext unique not null,
  phone           text,
  doc_type        app.doc_type,
  doc_number      text,
  is_platform_staff boolean not null default false,
  created_at      timestamptz not null default now()
);

create table app.memberships (
  org_id          uuid references app.organizations(id) on delete cascade,
  user_id         uuid references app.users(id) on delete cascade,
  role            app.member_role not null default 'asesor',
  created_at      timestamptz not null default now(),
  primary key (org_id, user_id)
);

-- Helpers de seguridad (usados por RLS)
create or replace function app.current_user_id() returns uuid
language sql stable as $$
  -- En Supabase reemplazar el cuerpo por: select auth.uid()
  select nullif(coalesce(current_setting('request.jwt.claim.sub', true),
                         (nullif(current_setting('request.jwt.claims', true), '')::jsonb)->>'sub'), '')::uuid
$$;

create or replace function app.my_org_ids() returns setof uuid
language sql stable security definer set search_path = app as $$
  select org_id from app.memberships where user_id = app.current_user_id()
$$;

create or replace function app.is_staff() returns boolean
language sql stable security definer set search_path = app as $$
  select coalesce((select is_platform_staff from app.users where id = app.current_user_id()), false)
$$;

-- ---------------------------------------------------------------------
-- 2. Documentos legales versionados y aceptaciones
-- ---------------------------------------------------------------------
create table app.legal_documents (
  id              uuid primary key default gen_random_uuid(),
  kind            app.legal_doc_kind not null,
  version         text not null,                       -- '2026-12-v1'
  body_markdown   text not null,
  body_sha256     text generated always as (encode(digest(body_markdown,'sha256'),'hex')) stored,
  effective_from  timestamptz not null,
  created_at      timestamptz not null default now(),
  unique (kind, version)
);

create table app.legal_acceptances (
  id              uuid primary key default gen_random_uuid(),
  document_id     uuid not null references app.legal_documents(id),
  org_id          uuid references app.organizations(id),
  user_id         uuid references app.users(id),
  accepted_at     timestamptz not null default now(),
  ip              inet,
  user_agent      text,
  unique (document_id, org_id, user_id)
);

-- ---------------------------------------------------------------------
-- 3. Catálogo maestro de vehículos (sin texto libre)
-- ---------------------------------------------------------------------
create table app.catalog_makes    (id serial primary key, name text unique not null);
create table app.catalog_lines    (id serial primary key, make_id int not null references app.catalog_makes(id), name text not null, unique (make_id, name));
create table app.catalog_versions (
  id              serial primary key,
  line_id         int not null references app.catalog_lines(id),
  name            text not null,                       -- 'Intens 1.3 Turbo CVT'
  year_from       int, year_to int,
  fasecolda_code  text,                                -- referencia de precio
  body_type       text, engine_cc int, fuel text, transmission text, traction text,
  unique (line_id, name, year_from)
);

-- ---------------------------------------------------------------------
-- 4. Vehículos
-- ---------------------------------------------------------------------
create table app.vehicles (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references app.organizations(id),
  responsible_user_id uuid references app.users(id),
  version_id      int references app.catalog_versions(id),
  -- Identificación (privada; nunca sale en vistas públicas)
  plate           text not null check (plate ~ '^[A-Z]{3}[0-9]{2}[0-9A-Z]$'),
  plate_last_char text generated always as (right(plate,1)) stored,
  vin             text,
  engine_number   text,
  -- Ficha
  model_year      int not null check (model_year between 1950 and 2100),
  vehicle_class   text not null,                       -- automóvil, camioneta, campero, moto...
  service_type    text not null default 'particular',
  registration_city_code text,
  color           text,
  mileage_km      int check (mileage_km >= 0),
  features        jsonb not null default '[]',         -- checklist equipamiento
  is_imported     boolean, is_armored boolean,
  -- Comercial
  price_cop       bigint not null check (price_cop > 0),
  negotiable      boolean not null default true,
  accepts_tradein boolean not null default false,
  financeable     boolean not null default false,
  ally_commission_pct numeric(5,2) check (ally_commission_pct between 0 and 20),
  ally_commission_fixed_cop bigint check (ally_commission_fixed_cop >= 0),
  status          app.vehicle_status not null default 'borrador',
  visibility      app.visibility not null default 'privada',
  location_city_code text not null default '63001',
  location_zone   text,                                -- sector, nunca dirección exacta
  description     text,
  -- Respaldo de mandato para vender (contrato de consignación / propiedad)
  sale_mandate_file_id uuid,
  published_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (not (ally_commission_pct is not null and ally_commission_fixed_cop is not null))
);
-- Un mismo vehículo no puede estar activo dos veces en la misma organización.
create unique index ux_vehicle_active_plate on app.vehicles(org_id, plate)
  where status in ('borrador','disponible','separado');
create index ix_vehicles_search on app.vehicles(location_city_code, status, visibility, price_cop);

-- Datos del propietario (dato personal; acceso restringido y con autorización)
create table app.vehicle_owner_data (
  vehicle_id      uuid primary key references app.vehicles(id) on delete cascade,
  owner_name_enc  bytea not null,                      -- pgp_sym_encrypt con llave en KMS/secret
  owner_doc_enc   bytea not null,
  consent_id      uuid not null,                       -- app.data_consents (autorización del dueño)
  created_at      timestamptz not null default now()
);

create table app.files (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid references app.organizations(id),
  storage_key     text not null,
  mime            text not null,
  bytes           bigint,
  sha256          text,
  uploaded_by     uuid references app.users(id),
  created_at      timestamptz not null default now()
);

create table app.vehicle_media (
  id              uuid primary key default gen_random_uuid(),
  vehicle_id      uuid not null references app.vehicles(id) on delete cascade,
  file_id         uuid not null references app.files(id),
  kind            text not null check (kind in ('foto','video','peritaje')),
  angle           text,                                -- frente_34, lateral, tablero...
  sort_order      int not null default 0,
  rights_declared boolean not null default true,       -- el aliado declara derechos sobre la imagen
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 5. Verificación (proveedor autorizado; nunca scraping)
-- ---------------------------------------------------------------------
create table app.verification_providers (
  id              serial primary key,
  name            text not null,                       -- 'Proveedor A' / 'Concesión RUNT (directo)'
  contract_ref    text,                                -- contrato que acredita acceso lícito
  is_active       boolean not null default true
);

create table app.verification_requests (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references app.organizations(id),
  vehicle_id      uuid not null references app.vehicles(id),
  provider_id     int not null references app.verification_providers(id),
  query_type      text not null,                       -- runt_vehiculo, simit_placa, soat, rtm
  requested_by    uuid references app.users(id),
  requested_at    timestamptz not null default now(),
  status          text not null check (status in ('pendiente','ok','sin_respuesta','error')),
  cost_cop        int,
  billed_to_quota boolean not null default true,
  raw_response    jsonb,                               -- minimizar: no guardar datos del dueño
  response_sha256 text
);

create table app.vehicle_legal_facts (
  id              uuid primary key default gen_random_uuid(),
  vehicle_id      uuid not null references app.vehicles(id) on delete cascade,
  fact_key        text not null check (fact_key in ('soat','rtm','prenda','limitacion','multas_simit','propietarios','impuesto','siniestros','blindaje','importado','estado_runt')),
  value_text      text not null,
  valid_until     date,
  source          app.fact_source not null,
  verification_id uuid references app.verification_requests(id),
  observed_at     timestamptz not null default now(),
  declared_by     uuid references app.users(id),
  check ((source = 'verificado') = (verification_id is not null))
);
create index ix_facts_latest on app.vehicle_legal_facts(vehicle_id, fact_key, observed_at desc);

-- ---------------------------------------------------------------------
-- 6. Contactos, Habeas Data y Ley 2300
-- ---------------------------------------------------------------------
create table app.contacts (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references app.organizations(id),   -- Responsable del dato
  full_name       text,
  phone_e164      text,
  email           citext,
  doc_type        app.doc_type, doc_number text,                    -- solo si es necesario
  source          app.channel not null,
  created_by      uuid references app.users(id),
  deleted_at      timestamptz,                                      -- supresión solicitada
  created_at      timestamptz not null default now(),
  unique (org_id, phone_e164)
);

create table app.data_consents (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references app.organizations(id),
  contact_id      uuid references app.contacts(id),
  subject_role    text not null check (subject_role in ('lead','propietario_vehiculo','usuario_aliado')),
  policy_document_id uuid not null references app.legal_documents(id),
  purposes        text[] not null,                     -- {'contacto_comercial','gestion_venta','compartir_con_aliados'}
  channel         app.channel not null,                -- canal por el que se obtuvo
  evidence        jsonb not null,                      -- texto mostrado, ip, mensaje WA id, grabación
  granted_at      timestamptz not null default now(),
  revoked_at      timestamptz,
  revoke_channel  app.channel
);
create index ix_consents_contact on app.data_consents(contact_id) where revoked_at is null;

-- Canales autorizados por el titular (Ley 2300, art. 3)
create table app.contact_channel_authorizations (
  contact_id      uuid references app.contacts(id) on delete cascade,
  channel         app.channel not null,
  authorized      boolean not null,
  authorized_at   timestamptz not null default now(),
  consent_id      uuid references app.data_consents(id),
  -- Horario distinto al legal solo con documento independiente
  extended_hours_doc_id uuid references app.legal_acceptances(id),
  primary key (contact_id, channel)
);

create table app.holidays_co (day date primary key, name text not null);

create table app.communications (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references app.organizations(id),
  contact_id      uuid not null references app.contacts(id),
  channel         app.channel not null,
  kind            app.msg_kind not null,
  template_code   text,
  sent_by         uuid references app.users(id),
  scheduled_for   timestamptz,
  sent_at         timestamptz,
  blocked_reason  text,
  provider_msg_id text,
  created_at      timestamptz not null default now()
);
create index ix_comm_freq on app.communications(contact_id, channel, sent_at) where kind = 'comercial';

-- ¿Se puede enviar un mensaje comercial ahora? Devuelve NULL si sí, o el motivo.
-- Reglas Ley 2300/2023 (verificar texto vigente y reglamentación con abogado):
--  L-V 07:00-19:00, sáb 08:00-15:00, no domingos ni festivos;
--  máx. 1 contacto por canal al día y 1 por semana; solo canales autorizados.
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
  if exists (select 1 from app.communications m where m.contact_id = p_contact and m.channel = p_channel
             and m.kind = 'comercial' and m.sent_at is not null
             and m.sent_at > p_at - interval '7 days') then
    return 'limite_semanal_canal';
  end if;
  return null;
end $$;

create or replace function app.trg_communications_guard() returns trigger
language plpgsql as $$
declare r text;
begin
  if new.kind = 'comercial' and new.sent_at is not null then
    r := app.commercial_contact_block_reason(new.contact_id, new.channel, new.sent_at);
    if r is not null then
      raise exception 'Envío comercial bloqueado: %', r using errcode = 'P2300';
    end if;
  end if;
  return new;
end $$;
create trigger communications_guard before insert or update of sent_at on app.communications
  for each row execute function app.trg_communications_guard();

-- ---------------------------------------------------------------------
-- 7. CRM: oportunidades, tareas, enlaces compartidos
-- ---------------------------------------------------------------------
create table app.share_links (
  id              uuid primary key default gen_random_uuid(),
  code            text unique not null,                -- /v/8K2D
  vehicle_id      uuid not null references app.vehicles(id),
  shared_by_org   uuid not null references app.organizations(id),
  shared_by_user  uuid references app.users(id),
  mode            text not null check (mode in ('con_marca','en_blanco')),
  clicks          int not null default 0,
  created_at      timestamptz not null default now()
);

create table app.leads (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references app.organizations(id),
  contact_id      uuid not null references app.contacts(id),
  vehicle_id      uuid references app.vehicles(id),
  share_link_id   uuid references app.share_links(id), -- atribución
  stage           app.lead_stage not null default 'nuevo',
  wants           jsonb,                               -- criterios para matching
  assigned_to     uuid references app.users(id),
  lost_reason     text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index ix_leads_board on app.leads(org_id, stage);

create table app.lead_activities (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid not null references app.leads(id) on delete cascade,
  kind            text not null,                       -- nota, llamada, cita, cambio_etapa, tarea
  body            text,
  due_at          timestamptz,
  done_at         timestamptz,
  user_id         uuid references app.users(id),
  created_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 8. Red de aliados y co-ventas
-- ---------------------------------------------------------------------
create table app.networks (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,                       -- 'Red Eje Cafetero'
  city_codes      text[] not null default '{63001}'
);

create table app.network_members (
  network_id      uuid references app.networks(id),
  org_id          uuid references app.organizations(id),
  status          text not null check (status in ('pendiente','activo','suspendido','retirado')),
  contract_acceptance_id uuid references app.legal_acceptances(id), -- contrato de red firmado
  joined_at       timestamptz,
  primary key (network_id, org_id)
);

create table app.network_requests (                    -- "Busco..."
  id              uuid primary key default gen_random_uuid(),
  network_id      uuid not null references app.networks(id),
  org_id          uuid not null references app.organizations(id),
  criteria        jsonb not null,                      -- sin datos personales del cliente
  summary         text not null,
  expires_at      timestamptz not null default now() + interval '30 days',
  created_at      timestamptz not null default now()
);

create table app.co_sales (
  id              uuid primary key default gen_random_uuid(),
  public_code     text unique not null,                -- CV-2026-0087
  network_id      uuid not null references app.networks(id),
  vehicle_id      uuid not null references app.vehicles(id),
  listing_org_id  uuid not null references app.organizations(id),   -- tiene el carro
  buyer_org_id    uuid not null references app.organizations(id),   -- trae comprador
  buyer_ref       text not null,                       -- referencia interna, sin PII
  commission_pct  numeric(5,2),
  commission_fixed_cop bigint,
  split_listing_pct numeric(5,2) not null check (split_listing_pct between 0 and 100),
  calc_base       text not null default 'precio_final_venta',
  accrual_event   text not null check (accrual_event in ('traspaso_registrado','pago_total_recibido')),
  payment_term_days int not null default 5,
  non_circumvention_months int not null default 12,
  contract_document_id uuid not null references app.legal_documents(id),
  status          app.co_sale_status not null default 'borrador',
  proposal_expires_at timestamptz,
  final_price_cop bigint,
  closed_at       timestamptz,
  created_by      uuid references app.users(id),
  created_at      timestamptz not null default now(),
  check (listing_org_id <> buyer_org_id),
  check ((commission_pct is null) <> (commission_fixed_cop is null))
);
-- Solo una co-venta viva por vehículo y aliado comprador (evita "yo lo traje primero" duplicado)
create unique index ux_cosale_live on app.co_sales(vehicle_id, buyer_org_id)
  where status in ('propuesta','aceptada');

create table app.co_sale_acceptances (
  co_sale_id      uuid references app.co_sales(id),
  org_id          uuid references app.organizations(id),
  user_id         uuid not null references app.users(id),
  accepted_at     timestamptz not null default now(),
  terms_sha256    text not null,                       -- hash de las condiciones aceptadas
  ip              inet, user_agent text,
  primary key (co_sale_id, org_id)
);

-- Bitácora append-only con cadena de hash (prueba ante conciliación/arbitraje)
create table app.co_sale_events (
  id              bigserial primary key,
  co_sale_id      uuid not null references app.co_sales(id),
  event           text not null,                       -- propuesta, aceptacion, rechazo, cierre, pago_reportado, pago_confirmado, disputa
  actor_user_id   uuid references app.users(id),
  actor_org_id    uuid references app.organizations(id),
  payload         jsonb not null default '{}',
  created_at      timestamptz not null default now(),
  prev_hash       text,
  hash            text not null
);

create or replace function app.trg_co_sale_events_chain() returns trigger
language plpgsql as $$
declare p text;
begin
  select hash into p from app.co_sale_events where co_sale_id = new.co_sale_id order by id desc limit 1;
  new.prev_hash := p;
  new.hash := encode(digest(coalesce(p,'') || new.co_sale_id::text || new.event ||
               coalesce(new.actor_user_id::text,'') || new.payload::text || new.created_at::text, 'sha256'), 'hex');
  return new;
end $$;
create trigger co_sale_events_chain before insert on app.co_sale_events
  for each row execute function app.trg_co_sale_events_chain();

create or replace function app.trg_block_mutation() returns trigger
language plpgsql as $$ begin raise exception 'Tabla de solo inserción: %', tg_table_name; end $$;
create trigger co_sale_events_ro before update or delete on app.co_sale_events
  for each row execute function app.trg_block_mutation();

-- Pasa a 'aceptada' solo cuando ambas partes aceptaron
create or replace function app.trg_co_sale_accept() returns trigger
language plpgsql as $$
begin
  insert into app.co_sale_events(co_sale_id, event, actor_user_id, actor_org_id, payload)
  values (new.co_sale_id, 'aceptacion', new.user_id, new.org_id, jsonb_build_object('terms_sha256', new.terms_sha256));
  update app.co_sales s set status = 'aceptada'
   where s.id = new.co_sale_id and s.status = 'propuesta'
     and (select count(*) from app.co_sale_acceptances a where a.co_sale_id = s.id
          and a.org_id in (s.listing_org_id, s.buyer_org_id)) = 2;
  return new;
end $$;
create trigger co_sale_accept after insert on app.co_sale_acceptances
  for each row execute function app.trg_co_sale_accept();

-- Reputación (vista materializada, se refresca por cron)
create materialized view app.ally_reputation as
select o.id as org_id,
       count(*) filter (where s.status in ('cerrada','comision_pagada')) as cierres,
       count(*) filter (where s.status = 'comision_pagada') as comisiones_pagadas,
       count(*) filter (where s.status = 'en_disputa') as disputas
from app.organizations o
left join app.co_sales s on o.id in (s.listing_org_id, s.buyer_org_id)
group by o.id;

-- ---------------------------------------------------------------------
-- 9. Sitio web por cliente, reportes, suscripción y auditoría
-- ---------------------------------------------------------------------
create table app.websites (
  org_id          uuid primary key references app.organizations(id),
  template_code   text not null default 'vitrina',
  custom_domain   citext unique,
  settings        jsonb not null default '{}',
  privacy_document_id uuid references app.legal_documents(id),
  published       boolean not null default false
);

create table app.abuse_reports (                       -- notificación y retiro
  id              uuid primary key default gen_random_uuid(),
  vehicle_id      uuid references app.vehicles(id),
  org_id          uuid references app.organizations(id),
  reason          text not null check (reason in ('posible_hurto','fraude','fotos_ajenas','datos_falsos','otro')),
  details         text,
  reporter_contact text,
  status          app.report_status not null default 'abierto',
  resolved_by     uuid references app.users(id),
  created_at      timestamptz not null default now(),
  resolved_at     timestamptz
);

create table app.subscriptions (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references app.organizations(id),
  plan_code       text not null,
  price_cop       int not null,
  verification_quota int not null default 0,
  period          tstzrange not null,
  payment_provider text, provider_ref text,
  status          text not null check (status in ('trial','activa','vencida','cancelada')),
  exclude using gist (org_id with =, period with &&)
);

create table app.audit_log (
  id              bigserial primary key,
  at              timestamptz not null default now(),
  user_id         uuid, org_id uuid,
  table_name      text not null,
  row_id          text,
  action          text not null,
  old_data        jsonb, new_data jsonb
);
create trigger audit_log_ro before update or delete on app.audit_log
  for each row execute function app.trg_block_mutation();

create or replace function app.trg_audit() returns trigger
language plpgsql security definer set search_path = app as $$
begin
  insert into app.audit_log(user_id, org_id, table_name, row_id, action, old_data, new_data)
  values (app.current_user_id(),
          coalesce((case when tg_op <> 'DELETE' then to_jsonb(new) end)->>'org_id', (to_jsonb(old))->>'org_id')::uuid,
          tg_table_name,
          coalesce((case when tg_op <> 'DELETE' then to_jsonb(new) end)->>'id', (to_jsonb(old))->>'id'),
          tg_op,
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
create trigger audit_vehicles   after insert or update or delete on app.vehicles   for each row execute function app.trg_audit();
create trigger audit_co_sales   after insert or update or delete on app.co_sales   for each row execute function app.trg_audit();
create trigger audit_consents   after insert or update or delete on app.data_consents for each row execute function app.trg_audit();
create trigger audit_identity   after insert or update or delete on app.org_identity for each row execute function app.trg_audit();

-- ---------------------------------------------------------------------
-- 10. Reglas de negocio de publicación
-- ---------------------------------------------------------------------
-- No se publica (red o pública) sin identidad verificada (art. 53) ni mandato de venta.
create or replace function app.trg_vehicle_publish_guard() returns trigger
language plpgsql as $$
begin
  if new.visibility in ('red','publica') and new.status = 'disponible' then
    if (select kyc_status from app.organizations where id = new.org_id) <> 'verificado' then
      raise exception 'La organización debe tener identidad verificada para publicar (Ley 1480 art. 53)';
    end if;
    if new.sale_mandate_file_id is null then
      raise exception 'Falta soporte de propiedad o mandato para vender';
    end if;
    if (select count(*) from app.vehicle_media m where m.vehicle_id = new.id and m.kind = 'foto') < 8 then
      raise exception 'Se requieren al menos 8 fotos para publicar';
    end if;
    new.published_at := coalesce(new.published_at, now());
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger vehicle_publish_guard before insert or update on app.vehicles
  for each row execute function app.trg_vehicle_publish_guard();

-- Vista pública: nunca expone placa completa, VIN, motor, ni datos del dueño.
create or replace view app.public_vehicles with (security_barrier) as
select v.id, v.org_id, v.model_year, v.vehicle_class, v.color, v.mileage_km, v.features,
       v.price_cop, v.negotiable, v.accepts_tradein, v.financeable, v.location_city_code, v.location_zone,
       v.description, v.plate_last_char, v.version_id, v.published_at,
       oi.legal_name as seller_name, oi.phone as seller_phone, oi.address as seller_address   -- art. 53
from app.vehicles v
join app.org_identity oi on oi.org_id = v.org_id and oi.verified_at is not null
where v.visibility = 'publica' and v.status in ('disponible','separado');

-- ---------------------------------------------------------------------
-- 11. Row Level Security
-- ---------------------------------------------------------------------
alter table app.vehicles          enable row level security;
alter table app.vehicle_owner_data enable row level security;
alter table app.contacts          enable row level security;
alter table app.data_consents     enable row level security;
alter table app.leads             enable row level security;
alter table app.communications    enable row level security;
alter table app.co_sales          enable row level security;
alter table app.co_sale_events    enable row level security;
alter table app.org_identity      enable row level security;

-- Vehículos: mi organización ve todo; miembros de la misma red ven los 'red'/'publica'.
create policy veh_own on app.vehicles for all
  using (org_id in (select app.my_org_ids()) or app.is_staff())
  with check (org_id in (select app.my_org_ids()));
create policy veh_network on app.vehicles for select
  using (visibility in ('red','publica') and status in ('disponible','separado') and exists (
    select 1 from app.network_members a join app.network_members b on a.network_id = b.network_id
     where a.org_id = vehicles.org_id and b.org_id in (select app.my_org_ids())
       and a.status = 'activo' and b.status = 'activo'));
-- Nota: la política de red expone columnas privadas (placa, VIN). En la API,
-- los aliados deben leer la red a través de una vista sin esas columnas.

create policy owner_data_own on app.vehicle_owner_data for all
  using (exists (select 1 from app.vehicles v where v.id = vehicle_id and v.org_id in (select app.my_org_ids())));

create policy contacts_own   on app.contacts      for all using (org_id in (select app.my_org_ids()));
create policy consents_own   on app.data_consents for all using (org_id in (select app.my_org_ids()));
create policy leads_own      on app.leads         for all using (org_id in (select app.my_org_ids()));
create policy comm_own       on app.communications for all using (org_id in (select app.my_org_ids()));
create policy identity_own   on app.org_identity  for all using (org_id in (select app.my_org_ids()) or app.is_staff());

create policy cosale_parties on app.co_sales for all
  using (listing_org_id in (select app.my_org_ids()) or buyer_org_id in (select app.my_org_ids()) or app.is_staff());
create policy cosale_ev_parties on app.co_sale_events for select
  using (exists (select 1 from app.co_sales s where s.id = co_sale_id and
         (s.listing_org_id in (select app.my_org_ids()) or s.buyer_org_id in (select app.my_org_ids()))));
create policy cosale_ev_insert on app.co_sale_events for insert
  with check (actor_org_id in (select app.my_org_ids()));

-- ---------------------------------------------------------------------
-- 12. Semillas mínimas
-- ---------------------------------------------------------------------
insert into app.networks(name, city_codes) values ('Red Eje Cafetero', '{63001,63130,63470,63190}');
-- 63001 Armenia, 63130 Calarcá, 63470 Montenegro, 63190 Circasia (verificar códigos DIVIPOLA)
-- Cargar app.holidays_co con los festivos de Colombia de cada año.
