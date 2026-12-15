-- =====================================================================
-- Cobro de suscripciones (pedido de sebas, 15 dic 2026).
--
-- Cada organización paga un plan que incluye N usuarios (3 al arrancar);
-- desde el N+1 paga cupos adicionales. Todo precio y plazo se edita desde
-- /staff, nunca en el código. La plataforma lleva su propio libro: planes,
-- estado por organización, cobros, pagos, ajustes y avisos de la pasarela.
--
-- Reglas que protegen al aliado:
--   * Si no paga: gracia → solo lectura → suspendida. Nunca se borra nada
--     aquí; exportar siempre queda disponible.
--   * Nunca se guardan datos de tarjeta ni de cuenta del pagador: solo
--     referencias de la pasarela (Habeas Data y fuera de alcance PCI).
--   * Un cobro congela el precio al emitirse: cambiar el plan no altera
--     cobros ya emitidos.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Parámetros globales (una sola fila)
-- ---------------------------------------------------------------------
create table app.billing_settings (
  id                   boolean primary key default true check (id),
  trial_days           int not null default 30 check (trial_days between 0 and 180),
  invoice_due_days     int not null default 5  check (invoice_due_days between 0 and 60),
  grace_days           int not null default 7  check (grace_days between 0 and 60),
  suspend_after_days   int not null default 30 check (suspend_after_days between 1 and 180),
  retention_months     int not null default 12 check (retention_months between 1 and 120),
  iva_rate             numeric(5,4) not null default 0 check (iva_rate between 0 and 0.3),
  prices_include_iva   boolean not null default true,
  iva_label            text not null default 'IVA por confirmar con el contador'
                       check (length(iva_label) between 3 and 160),
  updated_at           timestamptz not null default now(),
  updated_by           uuid references app.users(id),
  check (suspend_after_days > grace_days)
);
insert into app.billing_settings default values;

-- ---------------------------------------------------------------------
-- 2. Planes (editables por staff)
-- ---------------------------------------------------------------------
create table app.billing_plans (
  code                 text primary key check (code ~ '^[a-z0-9_]{2,40}$'),
  name                 text not null check (length(name) between 2 and 60),
  description          text check (description is null or length(description) <= 400),
  base_price_cop       int not null check (base_price_cop >= 0),
  included_users       int not null check (included_users between 1 and 500),
  extra_user_price_cop int not null check (extra_user_price_cop >= 0),
  period_months        int not null default 1 check (period_months in (1, 3, 6, 12)),
  default_for_kinds    app.org_kind[] not null default '{}',
  is_active            boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
-- Precios del presupuesto (punto medio de la hoja de ruta). El precio del
-- usuario adicional es de ejemplo: sebas lo fija en /staff.
insert into app.billing_plans (code, name, base_price_cop, included_users, extra_user_price_cop, default_for_kinds) values
 ('comisionista', 'Comisionista', 89000,  3, 29000, '{comisionista}'),
 ('compraventa',  'Compraventa',  249000, 3, 29000, '{compraventa,concesionario_usados}');

-- ---------------------------------------------------------------------
-- 3. Estado de cobro por organización
-- ---------------------------------------------------------------------
--   fundador     sin cobro hasta que staff lo active (organizaciones previas)
--   prueba       periodo de prueba hasta trial_ends_at
--   al_dia       sin cobros vencidos
--   en_gracia    cobro vencido, todavía puede trabajar (aviso visible)
--   solo_lectura ve, busca y exporta; no crea ni edita inventario
--   suspendida   solo facturación y exportación
--   cancelada    el dueño canceló y terminó el periodo pagado
create table app.org_billing (
  org_id               uuid primary key references app.organizations(id) on delete restrict,
  plan_code            text not null references app.billing_plans(code),
  extra_seats          int not null default 0 check (extra_seats between 0 and 500),
  status               text not null default 'prueba'
                       check (status in ('fundador','prueba','al_dia','en_gracia','solo_lectura','suspendida','cancelada')),
  status_changed_at    timestamptz not null default now(),
  trial_ends_at        timestamptz,
  paid_through         date,
  cancel_at_period_end boolean not null default false,
  canceled_at          timestamptz,
  staff_note           text check (staff_note is null or length(staff_note) <= 1000),
  updated_at           timestamptz not null default now()
);

create or replace function app.default_plan_for(p_kind app.org_kind) returns text
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select code from app.billing_plans
   where is_active and p_kind = any(default_for_kinds)
   order by base_price_cop, code limit 1
$$;

-- Toda organización nueva nace en prueba con el plan por defecto de su tipo.
create or replace function app.trg_org_billing_init() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare v_plan text; v_trial int;
begin
  if new.kind = 'plataforma' then return new; end if;
  v_plan := coalesce(app.default_plan_for(new.kind),
                     (select code from app.billing_plans where is_active order by base_price_cop limit 1));
  if v_plan is null then return new; end if;
  select trial_days into v_trial from app.billing_settings;
  insert into app.org_billing (org_id, plan_code, status, trial_ends_at)
  values (new.id, v_plan, 'prueba', now() + make_interval(days => coalesce(v_trial, 30)))
  on conflict (org_id) do nothing;
  return new;
end $$;
create trigger org_billing_init after insert on app.organizations
  for each row execute function app.trg_org_billing_init();

-- Las organizaciones que ya existen quedan como "fundador": sin cobro
-- hasta que staff lo active.
insert into app.org_billing (org_id, plan_code, status)
select o.id, coalesce(app.default_plan_for(o.kind), 'compraventa'), 'fundador'
  from app.organizations o
 where o.kind <> 'plataforma'
on conflict (org_id) do nothing;

-- ---------------------------------------------------------------------
-- 4. Cobros, pagos, ajustes y avisos de la pasarela
-- ---------------------------------------------------------------------
create sequence app.billing_invoice_seq;

create table app.billing_invoices (
  id                   uuid primary key default gen_random_uuid(),
  number               text not null unique
                       default 'C-' || lpad(nextval('app.billing_invoice_seq')::text, 6, '0'),
  org_id               uuid not null references app.organizations(id) on delete restrict,
  period_start         date not null,
  period_end           date not null check (period_end >= period_start),
  -- Copia congelada del plan al emitir.
  plan_code            text not null,
  plan_name            text not null,
  base_price_cop       int not null check (base_price_cop >= 0),
  included_users       int not null,
  extra_seats          int not null check (extra_seats >= 0),
  extra_user_price_cop int not null check (extra_user_price_cop >= 0),
  adjustments_cop      int not null default 0,
  subtotal_cop         int not null check (subtotal_cop >= 0),
  iva_rate             numeric(5,4) not null,
  prices_include_iva   boolean not null,
  iva_cop              int not null check (iva_cop >= 0),
  total_cop            int not null check (total_cop >= 0),
  status               text not null default 'pendiente'
                       check (status in ('pendiente','pagado','vencido','anulado')),
  issued_at            timestamptz not null default now(),
  due_at               timestamptz not null,
  paid_at              timestamptz,
  voided_at            timestamptz,
  void_reason          text check (void_reason is null or length(void_reason) <= 500),
  -- Número del documento DIAN (factura electrónica) si se emitió por fuera.
  dian_document_ref    text check (dian_document_ref is null or length(dian_document_ref) <= 80),
  created_by           uuid references app.users(id)
);
create unique index ux_invoice_period on app.billing_invoices(org_id, period_start) where status <> 'anulado';
create index ix_invoices_org on app.billing_invoices(org_id, issued_at desc);

-- Cargos o descuentos pendientes (prorrateo de cupos, cortesías) que se
-- suman al siguiente cobro.
create table app.billing_adjustments (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references app.organizations(id) on delete restrict,
  amount_cop           int not null check (amount_cop <> 0),
  reason               text not null check (length(reason) between 3 and 200),
  invoice_id           uuid references app.billing_invoices(id),
  created_by           uuid references app.users(id),
  created_at           timestamptz not null default now()
);
create index ix_adjustments_pending on app.billing_adjustments(org_id) where invoice_id is null;

-- Solo referencias: nunca número de tarjeta, banco ni documento del pagador.
create table app.billing_payments (
  id                   uuid primary key default gen_random_uuid(),
  invoice_id           uuid not null references app.billing_invoices(id) on delete restrict,
  org_id               uuid not null references app.organizations(id) on delete restrict,
  provider             text not null check (provider in ('wompi','manual')),
  reference            text not null unique check (length(reference) between 6 and 80),
  provider_tx_id       text check (provider_tx_id is null or length(provider_tx_id) <= 80),
  method               text check (method in ('PSE','CARD','NEQUI','BANCOLOMBIA_TRANSFER','BANCOLOMBIA_QR',
                                              'TRANSFERENCIA','EFECTIVO','OTRO')),
  amount_cop           int not null check (amount_cop > 0),
  status               text not null default 'pendiente'
                       check (status in ('pendiente','aprobado','rechazado','anulado','error')),
  note                 text check (note is null or length(note) <= 500),
  support_file_id      uuid references app.files(id),
  recorded_by          uuid references app.users(id),
  created_at           timestamptz not null default now(),
  approved_at          timestamptz,
  unique (provider, provider_tx_id)
);
create index ix_payments_invoice on app.billing_payments(invoice_id);

-- Cada aviso de la pasarela, válido o no. event_key único = idempotencia.
create table app.billing_provider_events (
  id                   bigserial primary key,
  provider             text not null check (provider in ('wompi')),
  event_key            text not null,
  event_type           text,
  provider_tx_id       text,
  tx_status            text,
  signature_valid      boolean not null,
  payload              jsonb not null default '{}',
  received_at          timestamptz not null default now(),
  processed_at         timestamptz,
  result               text check (result is null or length(result) <= 300),
  unique (provider, event_key)
);
create trigger billing_events_no_delete before delete on app.billing_provider_events
  for each row execute function app.trg_block_mutation();

-- ---------------------------------------------------------------------
-- 5. Seguridad: RLS forzado, lectura por rol, escritura solo por funciones
-- ---------------------------------------------------------------------
alter table app.billing_settings        enable row level security;
alter table app.billing_plans           enable row level security;
alter table app.org_billing             enable row level security;
alter table app.billing_invoices        enable row level security;
alter table app.billing_adjustments     enable row level security;
alter table app.billing_payments        enable row level security;
alter table app.billing_provider_events enable row level security;
alter table app.billing_settings        force row level security;
alter table app.billing_plans           force row level security;
alter table app.org_billing             force row level security;
alter table app.billing_invoices        force row level security;
alter table app.billing_adjustments     force row level security;
alter table app.billing_payments        force row level security;
alter table app.billing_provider_events force row level security;

grant select on app.billing_settings, app.billing_plans, app.org_billing,
  app.billing_invoices, app.billing_adjustments, app.billing_payments to authenticated;
grant select on app.billing_provider_events to authenticated;
grant all on app.billing_settings, app.billing_plans, app.org_billing, app.billing_invoices,
  app.billing_adjustments, app.billing_payments, app.billing_provider_events to service_role;
grant usage on sequence app.billing_invoice_seq, app.billing_provider_events_id_seq to service_role;

-- Precios y parámetros: públicos para cualquier usuario con sesión.
create policy bset_read on app.billing_settings for select to authenticated using (true);
create policy bplan_read on app.billing_plans for select to authenticated using (is_active or app.is_staff());
-- Estado de la organización: lo ven sus miembros (para mostrar avisos).
create policy obill_read on app.org_billing for select to authenticated
  using (org_id in (select app.my_org_ids()) or app.is_staff());
-- Dinero: solo owner/admin con MFA y staff.
create policy binv_read on app.billing_invoices for select to authenticated
  using (org_id in (select app.my_admin_org_ids()) or app.is_staff());
create policy badj_read on app.billing_adjustments for select to authenticated
  using (org_id in (select app.my_admin_org_ids()) or app.is_staff());
create policy bpay_read on app.billing_payments for select to authenticated
  using (org_id in (select app.my_admin_org_ids()) or app.is_staff());
create policy bevt_read on app.billing_provider_events for select to authenticated using (app.is_staff());

create trigger audit_billing_settings after insert or update or delete on app.billing_settings
  for each row execute function app.trg_audit();
create trigger audit_billing_plans after insert or update or delete on app.billing_plans
  for each row execute function app.trg_audit();
create trigger audit_org_billing after insert or update or delete on app.org_billing
  for each row execute function app.trg_audit();
create trigger audit_billing_invoices after insert or update or delete on app.billing_invoices
  for each row execute function app.trg_audit();
create trigger audit_billing_adjustments after insert or update or delete on app.billing_adjustments
  for each row execute function app.trg_audit();
create trigger audit_billing_payments after insert or update or delete on app.billing_payments
  for each row execute function app.trg_audit();

-- La tabla vieja de suscripciones queda sin uso (nunca tuvo datos).
comment on table app.subscriptions is 'Sin uso desde 20261215140015_cobro: ver org_billing y billing_invoices.';

-- ---------------------------------------------------------------------
-- 6. Cupos de usuarios
-- ---------------------------------------------------------------------
create or replace function app.org_seat_usage(p_org uuid)
returns table (included int, extra int, cap int, members int, pending_invites int)
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select p.included_users, b.extra_seats, p.included_users + b.extra_seats,
         (select count(*)::int from app.memberships m where m.org_id = p_org),
         (select count(*)::int from app.org_invitations i
           where i.org_id = p_org and i.accepted_at is null and i.revoked_at is null and i.expires_at > now())
    from app.org_billing b join app.billing_plans p on p.code = b.plan_code
   where b.org_id = p_org
     and (p_org in (select app.my_org_ids()) or app.is_staff() or app.current_user_id() is null)
$$;
revoke all on function app.org_seat_usage(uuid) from public, anon;
grant execute on function app.org_seat_usage(uuid) to authenticated, service_role;

-- Cupo total; null = sin límite (organización sin registro de cobro).
create or replace function app.org_seat_cap(p_org uuid) returns int
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select p.included_users + b.extra_seats
    from app.org_billing b join app.billing_plans p on p.code = b.plan_code
   where b.org_id = p_org
$$;
revoke all on function app.org_seat_cap(uuid) from public, anon, authenticated;

create or replace function app.trg_seat_limit() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare v_cap int; v_used int;
begin
  v_cap := app.org_seat_cap(new.org_id);
  if v_cap is null then return new; end if;
  -- Bloqueo por organización para que dos invitaciones simultáneas no se cuelen.
  perform 1 from app.org_billing where org_id = new.org_id for update;
  if tg_table_name = 'memberships' then
    v_used := (select count(*) from app.memberships where org_id = new.org_id);
  else
    v_used := (select count(*) from app.memberships where org_id = new.org_id)
            + (select count(*) from app.org_invitations
                where org_id = new.org_id and accepted_at is null and revoked_at is null and expires_at > now());
  end if;
  if v_used + 1 > v_cap then
    raise exception 'Tu plan permite % usuarios y ya los usas todos. Compra un cupo adicional en Facturación.', v_cap
      using errcode = 'P0001', hint = 'cupos_agotados';
  end if;
  return new;
end $$;
create trigger seat_limit_members before insert on app.memberships
  for each row execute function app.trg_seat_limit();
create trigger seat_limit_invitations before insert on app.org_invitations
  for each row execute function app.trg_seat_limit();

-- ---------------------------------------------------------------------
-- 7. Solo lectura por mora (en la BD, no solo en la pantalla)
-- ---------------------------------------------------------------------
create or replace function app.org_is_writable(p_org uuid) returns boolean
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select coalesce((select status in ('fundador','prueba','al_dia','en_gracia')
                     from app.org_billing where org_id = p_org), true)
$$;
grant execute on function app.org_is_writable(uuid) to authenticated, service_role;

-- Bloquea crear (y en inventario, editar) cuando la organización está en
-- solo lectura, suspendida o cancelada. No bloquea actualizar ni suprimir
-- clientes y contactos: el aliado debe poder atender solicitudes de
-- titulares (Ley 1581) aunque esté en mora.
-- TG_ARGV[0] = columna con la organización ('vehicle' = buscar por vehículo).
create or replace function app.trg_require_writable_org() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare v_org uuid;
begin
  if app.current_user_id() is null then return new; end if;   -- procesos del sistema
  if tg_argv[0] = 'vehicle' then
    select org_id into v_org from app.vehicles where id = new.vehicle_id;
  else
    v_org := (to_jsonb(new) ->> tg_argv[0])::uuid;
  end if;
  if v_org is not null and not app.org_is_writable(v_org) then
    raise exception 'Tu cuenta está en solo lectura por un pago pendiente. Paga en Facturación para seguir editando; puedes exportar tus datos.'
      using errcode = '42501', hint = 'cuenta_solo_lectura';
  end if;
  return new;
end $$;

create trigger billing_writable before insert or update on app.vehicles
  for each row execute function app.trg_require_writable_org('org_id');
create trigger billing_writable before insert or update on app.vehicle_media
  for each row execute function app.trg_require_writable_org('vehicle');
create trigger billing_writable before insert on app.files
  for each row execute function app.trg_require_writable_org('org_id');
create trigger billing_writable before insert on app.leads
  for each row execute function app.trg_require_writable_org('org_id');
create trigger billing_writable before insert on app.contacts
  for each row execute function app.trg_require_writable_org('org_id');
create trigger billing_writable before insert on app.tickets
  for each row execute function app.trg_require_writable_org('org_id');
create trigger billing_writable before insert on app.org_invitations
  for each row execute function app.trg_require_writable_org('org_id');
create trigger billing_writable before insert on app.ally_invitations
  for each row execute function app.trg_require_writable_org('inviter_org_id');

-- ---------------------------------------------------------------------
-- 8. Recalcular estados (staff hoy; tarea programada en la entrega 3)
-- ---------------------------------------------------------------------
create or replace function app.billing_refresh_org(p_org uuid) returns text
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  b app.org_billing;
  s app.billing_settings;
  v_ref timestamptz;
  v_days int;
  v_new text;
begin
  select * into b from app.org_billing where org_id = p_org for update;
  if not found then return null; end if;
  if b.status in ('fundador','cancelada') then return b.status; end if;
  select * into s from app.billing_settings;

  update app.billing_invoices set status = 'vencido'
   where org_id = p_org and status = 'pendiente' and due_at < now();

  -- Cancelación al final del periodo pagado.
  if b.cancel_at_period_end and (b.paid_through is null or b.paid_through < current_date)
     and (b.status <> 'prueba' or b.trial_ends_at < now()) then
    v_new := 'cancelada';
  else
    select min(due_at) into v_ref from app.billing_invoices
     where org_id = p_org and status in ('pendiente','vencido') and due_at < now();
    if v_ref is null and b.status = 'prueba' and b.trial_ends_at < now()
       and (b.paid_through is null or b.paid_through < current_date) then
      v_ref := b.trial_ends_at;
    end if;
    if v_ref is null then
      v_new := case when b.status = 'prueba' and b.trial_ends_at >= now() then 'prueba' else 'al_dia' end;
    else
      v_days := greatest(1, ceil(extract(epoch from now() - v_ref) / 86400)::int);
      v_new := case when v_days <= s.grace_days then 'en_gracia'
                    when v_days <= s.suspend_after_days then 'solo_lectura'
                    else 'suspendida' end;
    end if;
  end if;

  if v_new is distinct from b.status then
    update app.org_billing
       set status = v_new, status_changed_at = now(), updated_at = now(),
           canceled_at = case when v_new = 'cancelada' then now() else canceled_at end
     where org_id = p_org;
  end if;
  return v_new;
end $$;
revoke all on function app.billing_refresh_org(uuid) from public, anon, authenticated;
grant execute on function app.billing_refresh_org(uuid) to service_role;

create or replace function app.staff_billing_refresh_all() returns int
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare r record; n int := 0;
begin
  if not app.is_staff() and app.current_user_id() is not null then
    raise exception 'Solo staff' using errcode = '42501';
  end if;
  for r in select org_id from app.org_billing where status not in ('fundador','cancelada') loop
    perform app.billing_refresh_org(r.org_id); n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.staff_billing_refresh_all() from public, anon;
grant execute on function app.staff_billing_refresh_all() to authenticated, service_role;

-- Aplica un pago aprobado: si cubre el cobro, lo marca pagado y extiende
-- el periodo pagado. La usan el pago manual y (entrega 2) el webhook.
create or replace function app.billing_apply_payment(p_payment uuid) returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare v_inv app.billing_invoices; v_paid int;
begin
  select i.* into v_inv from app.billing_invoices i
    join app.billing_payments p on p.invoice_id = i.id
   where p.id = p_payment and p.status = 'aprobado'
   for update of i;
  if not found or v_inv.status in ('pagado','anulado') then return; end if;
  select coalesce(sum(amount_cop), 0) into v_paid from app.billing_payments
   where invoice_id = v_inv.id and status = 'aprobado';
  if v_paid >= v_inv.total_cop then
    update app.billing_invoices set status = 'pagado', paid_at = now() where id = v_inv.id;
    update app.org_billing
       set paid_through = greatest(coalesce(paid_through, v_inv.period_end), v_inv.period_end),
           status = case when status in ('fundador','cancelada') then status else 'al_dia' end,
           status_changed_at = case when status in ('fundador','cancelada','al_dia') then status_changed_at else now() end,
           updated_at = now()
     where org_id = v_inv.org_id;
    perform app.billing_refresh_org(v_inv.org_id);
  end if;
end $$;
revoke all on function app.billing_apply_payment(uuid) from public, anon, authenticated;
grant execute on function app.billing_apply_payment(uuid) to service_role;

-- ---------------------------------------------------------------------
-- 9. Funciones del dueño: cupos y cancelación
-- ---------------------------------------------------------------------
create or replace function app.is_org_owner_mfa(p_org uuid) returns boolean
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select exists (select 1 from app.memberships
                  where org_id = p_org and user_id = app.current_user_id() and role = 'owner')
     and app.session_is_aal2()
$$;

create or replace function app.billing_set_extra_seats(p_org uuid, p_extra int) returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  b app.org_billing; p app.billing_plans; u record;
  v_inv app.billing_invoices; v_days int; v_left int; v_amount int;
begin
  if not app.is_org_owner_mfa(p_org) then
    raise exception 'Solo el dueño con verificación en dos pasos cambia los cupos' using errcode = '42501';
  end if;
  if p_extra is null or p_extra < 0 or p_extra > 500 then raise exception 'Cantidad de cupos inválida'; end if;
  select * into b from app.org_billing where org_id = p_org for update;
  if not found then raise exception 'La organización no tiene plan'; end if;
  if b.status = 'cancelada' then raise exception 'La suscripción está cancelada'; end if;
  select * into p from app.billing_plans where code = b.plan_code;
  select * into u from app.org_seat_usage(p_org);
  if p.included_users + p_extra < u.members + u.pending_invites then
    raise exception 'Usas % cupos (miembros e invitaciones pendientes). Retira personas antes de bajar cupos.',
      u.members + u.pending_invites;
  end if;

  -- Subir cupos a mitad de un periodo pagado: prorrateo al siguiente cobro.
  -- Bajar cupos no devuelve dinero del periodo en curso.
  if p_extra > b.extra_seats and b.paid_through is not null and b.paid_through >= current_date then
    select * into v_inv from app.billing_invoices
     where org_id = p_org and status = 'pagado' and period_end = b.paid_through
     order by period_start desc limit 1;
    if found then
      v_days := v_inv.period_end - v_inv.period_start + 1;
      v_left := b.paid_through - current_date + 1;
      v_amount := round((p_extra - b.extra_seats) * p.extra_user_price_cop * v_left::numeric / v_days);
      if v_amount > 0 then
        insert into app.billing_adjustments (org_id, amount_cop, reason, created_by)
        values (p_org, v_amount,
                format('Prorrateo de %s cupo(s) adicional(es) por %s día(s)', p_extra - b.extra_seats, v_left),
                app.current_user_id());
      end if;
    end if;
  end if;

  update app.org_billing set extra_seats = p_extra, updated_at = now() where org_id = p_org;
end $$;
revoke all on function app.billing_set_extra_seats(uuid, int) from public, anon;
grant execute on function app.billing_set_extra_seats(uuid, int) to authenticated;

-- Cancelar (o reactivar) al final del periodo pagado. Sin penalidad.
create or replace function app.billing_set_cancel(p_org uuid, p_cancel boolean) returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if not app.is_org_owner_mfa(p_org) then
    raise exception 'Solo el dueño con verificación en dos pasos puede cancelar' using errcode = '42501';
  end if;
  update app.org_billing set cancel_at_period_end = coalesce(p_cancel, false), updated_at = now()
   where org_id = p_org and status <> 'cancelada';
  if not found then raise exception 'La suscripción ya está cancelada; escríbenos para reactivarla'; end if;
end $$;
revoke all on function app.billing_set_cancel(uuid, boolean) from public, anon;
grant execute on function app.billing_set_cancel(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- 10. Funciones de staff
-- ---------------------------------------------------------------------
create or replace function app.staff_upsert_plan(
  p_code text, p_name text, p_base int, p_included int, p_extra_price int,
  p_period_months int default 1, p_kinds app.org_kind[] default '{}', p_active boolean default true,
  p_description text default null)
returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if not app.is_staff() then raise exception 'Solo staff' using errcode = '42501'; end if;
  if 'plataforma' = any(coalesce(p_kinds, '{}')) then raise exception 'Tipo de organización no permitido'; end if;
  insert into app.billing_plans (code, name, description, base_price_cop, included_users, extra_user_price_cop,
                                 period_months, default_for_kinds, is_active)
  values (lower(trim(p_code)), trim(p_name), nullif(trim(coalesce(p_description, '')), ''), p_base, p_included,
          p_extra_price, coalesce(p_period_months, 1), coalesce(p_kinds, '{}'), coalesce(p_active, true))
  on conflict (code) do update
     set name = excluded.name, description = excluded.description, base_price_cop = excluded.base_price_cop,
         included_users = excluded.included_users, extra_user_price_cop = excluded.extra_user_price_cop,
         period_months = excluded.period_months, default_for_kinds = excluded.default_for_kinds,
         is_active = excluded.is_active, updated_at = now();
end $$;
revoke all on function app.staff_upsert_plan(text, text, int, int, int, int, app.org_kind[], boolean, text) from public, anon;
grant execute on function app.staff_upsert_plan(text, text, int, int, int, int, app.org_kind[], boolean, text) to authenticated;

create or replace function app.staff_update_billing_settings(
  p_trial_days int, p_due_days int, p_grace_days int, p_suspend_after_days int, p_retention_months int,
  p_iva_rate numeric, p_prices_include_iva boolean, p_iva_label text)
returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if not app.is_staff() then raise exception 'Solo staff' using errcode = '42501'; end if;
  update app.billing_settings
     set trial_days = p_trial_days, invoice_due_days = p_due_days, grace_days = p_grace_days,
         suspend_after_days = p_suspend_after_days, retention_months = p_retention_months,
         iva_rate = p_iva_rate, prices_include_iva = p_prices_include_iva, iva_label = trim(p_iva_label),
         updated_at = now(), updated_by = app.current_user_id();
end $$;
revoke all on function app.staff_update_billing_settings(int, int, int, int, int, numeric, boolean, text) from public, anon;
grant execute on function app.staff_update_billing_settings(int, int, int, int, int, numeric, boolean, text) to authenticated;

-- Cambiar plan, estado o prueba de una organización (con motivo).
create or replace function app.staff_set_org_billing(
  p_org uuid, p_plan text, p_status text, p_trial_ends_at timestamptz, p_note text)
returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if not app.is_staff() then raise exception 'Solo staff' using errcode = '42501'; end if;
  if length(trim(coalesce(p_note, ''))) < 5 then raise exception 'Escribe el motivo del cambio'; end if;
  if not exists (select 1 from app.billing_plans where code = p_plan) then raise exception 'Plan inexistente'; end if;
  update app.org_billing
     set plan_code = p_plan,
         status = p_status,
         status_changed_at = case when status is distinct from p_status then now() else status_changed_at end,
         trial_ends_at = p_trial_ends_at,
         cancel_at_period_end = case when p_status = 'cancelada' then false else cancel_at_period_end end,
         canceled_at = case when p_status = 'cancelada' then coalesce(canceled_at, now()) else null end,
         staff_note = trim(p_note), updated_at = now()
   where org_id = p_org;
  if not found then raise exception 'Organización sin registro de cobro'; end if;
end $$;
revoke all on function app.staff_set_org_billing(uuid, text, text, timestamptz, text) from public, anon;
grant execute on function app.staff_set_org_billing(uuid, text, text, timestamptz, text) to authenticated;

-- Emite el cobro de un periodo con el precio vigente y los ajustes pendientes.
create or replace function app.billing_issue_invoice(p_org uuid, p_period_start date) returns uuid
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  b app.org_billing; p app.billing_plans; s app.billing_settings;
  v_adj int; v_sub int; v_iva int; v_total int; v_id uuid;
begin
  if not app.is_staff() and app.current_user_id() is not null then
    raise exception 'Solo staff' using errcode = '42501';
  end if;
  select * into b from app.org_billing where org_id = p_org for update;
  if not found then raise exception 'Organización sin registro de cobro'; end if;
  if b.status = 'cancelada' then raise exception 'La suscripción está cancelada'; end if;
  select * into p from app.billing_plans where code = b.plan_code;
  select * into s from app.billing_settings;
  select coalesce(sum(amount_cop), 0) into v_adj from app.billing_adjustments
   where org_id = p_org and invoice_id is null;

  v_sub := greatest(0, p.base_price_cop + b.extra_seats * p.extra_user_price_cop + v_adj);
  if s.prices_include_iva then
    v_total := v_sub;
    v_iva := round(v_sub - v_sub / (1 + s.iva_rate));
  else
    v_iva := round(v_sub * s.iva_rate);
    v_total := v_sub + v_iva;
  end if;

  insert into app.billing_invoices (org_id, period_start, period_end, plan_code, plan_name, base_price_cop,
    included_users, extra_seats, extra_user_price_cop, adjustments_cop, subtotal_cop, iva_rate,
    prices_include_iva, iva_cop, total_cop, due_at, created_by)
  values (p_org, p_period_start, (p_period_start + make_interval(months => p.period_months))::date - 1,
          p.code, p.name, p.base_price_cop, p.included_users, b.extra_seats, p.extra_user_price_cop, v_adj,
          v_sub, s.iva_rate, s.prices_include_iva, v_iva, v_total,
          now() + make_interval(days => s.invoice_due_days), app.current_user_id())
  returning id into v_id;

  update app.billing_adjustments set invoice_id = v_id where org_id = p_org and invoice_id is null;
  -- Una organización fundadora pasa a cobro normal al emitirle su primer cobro.
  if b.status = 'fundador' then
    update app.org_billing set status = 'al_dia', status_changed_at = now(), updated_at = now() where org_id = p_org;
  end if;
  return v_id;
end $$;
revoke all on function app.billing_issue_invoice(uuid, date) from public, anon;
grant execute on function app.billing_issue_invoice(uuid, date) to authenticated, service_role;

create or replace function app.staff_void_invoice(p_invoice uuid, p_reason text) returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare v_org uuid;
begin
  if not app.is_staff() then raise exception 'Solo staff' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Escribe el motivo de la anulación'; end if;
  update app.billing_invoices set status = 'anulado', voided_at = now(), void_reason = trim(p_reason)
   where id = p_invoice and status in ('pendiente','vencido')
  returning org_id into v_org;
  if not found then raise exception 'Solo se anulan cobros pendientes o vencidos'; end if;
  -- Los ajustes vuelven a quedar pendientes para el siguiente cobro.
  update app.billing_adjustments set invoice_id = null where invoice_id = p_invoice;
  perform app.billing_refresh_org(v_org);
end $$;
revoke all on function app.staff_void_invoice(uuid, text) from public, anon;
grant execute on function app.staff_void_invoice(uuid, text) to authenticated;

-- Pago por transferencia o efectivo, registrado por staff.
create or replace function app.staff_record_manual_payment(
  p_invoice uuid, p_amount int, p_method text, p_note text, p_support_file uuid default null)
returns uuid
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare v_inv app.billing_invoices; v_id uuid;
begin
  if not app.is_staff() then raise exception 'Solo staff' using errcode = '42501'; end if;
  if p_method not in ('TRANSFERENCIA','EFECTIVO','OTRO') then raise exception 'Medio de pago inválido'; end if;
  if length(trim(coalesce(p_note, ''))) < 5 then raise exception 'Describe el pago (banco, fecha, comprobante)'; end if;
  select * into v_inv from app.billing_invoices where id = p_invoice;
  if not found or v_inv.status not in ('pendiente','vencido') then raise exception 'El cobro no admite pagos'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Monto inválido'; end if;
  insert into app.billing_payments (invoice_id, org_id, provider, reference, method, amount_cop, status,
                                    note, support_file_id, recorded_by, approved_at)
  values (p_invoice, v_inv.org_id, 'manual', 'MAN-' || replace(gen_random_uuid()::text, '-', ''), p_method,
          p_amount, 'aprobado', trim(p_note), p_support_file, app.current_user_id(), now())
  returning id into v_id;
  perform app.billing_apply_payment(v_id);
  return v_id;
end $$;
revoke all on function app.staff_record_manual_payment(uuid, int, text, text, uuid) from public, anon;
grant execute on function app.staff_record_manual_payment(uuid, int, text, text, uuid) to authenticated;

create or replace function app.staff_add_adjustment(p_org uuid, p_amount int, p_reason text) returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if not app.is_staff() then raise exception 'Solo staff' using errcode = '42501'; end if;
  insert into app.billing_adjustments (org_id, amount_cop, reason, created_by)
  values (p_org, p_amount, trim(p_reason), app.current_user_id());
end $$;
revoke all on function app.staff_add_adjustment(uuid, int, text) from public, anon;
grant execute on function app.staff_add_adjustment(uuid, int, text) to authenticated;

-- Resumen para /staff: una fila por organización.
create or replace function app.staff_billing_overview()
returns table (org_id uuid, display_name text, kind app.org_kind, plan_code text, status text,
               status_changed_at timestamptz, trial_ends_at timestamptz, paid_through date,
               cancel_at_period_end boolean, included_users int, extra_seats int, members int,
               monthly_cop int, open_balance_cop bigint, oldest_due_at timestamptz)
language plpgsql stable security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if not app.is_staff() then raise exception 'Solo staff' using errcode = '42501'; end if;
  return query
  select o.id, o.display_name, o.kind, b.plan_code, b.status, b.status_changed_at, b.trial_ends_at,
         b.paid_through, b.cancel_at_period_end, p.included_users, b.extra_seats,
         (select count(*)::int from app.memberships m where m.org_id = o.id),
         ((p.base_price_cop + b.extra_seats * p.extra_user_price_cop) / p.period_months)::int,
         (select coalesce(sum(i.total_cop), 0) - coalesce((select sum(pp.amount_cop) from app.billing_payments pp
                  join app.billing_invoices ii on ii.id = pp.invoice_id
                 where ii.org_id = o.id and ii.status in ('pendiente','vencido') and pp.status = 'aprobado'), 0)
            from app.billing_invoices i where i.org_id = o.id and i.status in ('pendiente','vencido')),
         (select min(i.due_at) from app.billing_invoices i where i.org_id = o.id and i.status in ('pendiente','vencido'))
    from app.org_billing b
    join app.organizations o on o.id = b.org_id
    join app.billing_plans p on p.code = b.plan_code
   order by o.display_name;
end $$;
revoke all on function app.staff_billing_overview() from public, anon;
grant execute on function app.staff_billing_overview() to authenticated;

-- ---------------------------------------------------------------------
-- 11. Wompi: intento de pago y avisos firmados
-- ---------------------------------------------------------------------
-- El dueño o admin abre un intento de pago. El servidor firma el checkout
-- (referencia + monto + moneda + secreto de integridad) y redirige a Wompi.
create or replace function app.billing_create_checkout(p_invoice uuid)
returns table (reference text, amount_cop int, invoice_number text)
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare v_inv app.billing_invoices; v_paid int; v_ref text;
begin
  select * into v_inv from app.billing_invoices where id = p_invoice;
  if not found or v_inv.org_id not in (select app.my_admin_org_ids()) then
    raise exception 'Cobro no encontrado' using errcode = '42501';
  end if;
  if v_inv.status not in ('pendiente','vencido') then raise exception 'Este cobro no tiene saldo por pagar'; end if;
  if (select count(*) from app.billing_payments where invoice_id = p_invoice and provider = 'wompi'
        and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Demasiados intentos de pago. Espera unos minutos.';
  end if;
  select coalesce(sum(p.amount_cop), 0) into v_paid from app.billing_payments p
   where p.invoice_id = p_invoice and p.status = 'aprobado';
  if v_inv.total_cop - v_paid <= 0 then raise exception 'Este cobro no tiene saldo por pagar'; end if;
  v_ref := v_inv.number || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  insert into app.billing_payments (invoice_id, org_id, provider, reference, amount_cop, status, recorded_by)
  values (p_invoice, v_inv.org_id, 'wompi', v_ref, v_inv.total_cop - v_paid, 'pendiente', app.current_user_id());
  return query select v_ref, v_inv.total_cop - v_paid, v_inv.number;
end $$;
revoke all on function app.billing_create_checkout(uuid) from public, anon;
grant execute on function app.billing_create_checkout(uuid) to authenticated;

-- Registra un aviso de Wompi. Solo service_role (el Worker), después de
-- verificar la firma y de releer la transacción en el API de Wompi.
-- Idempotente: el mismo event_key no se procesa dos veces.
create or replace function app.billing_wompi_event(
  p_event_key text, p_event_type text, p_signature_valid boolean,
  p_reference text, p_tx_id text, p_tx_status text, p_amount_in_cents bigint, p_currency text,
  p_method text, p_payload jsonb)
returns text
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  v_event bigint; v_pay app.billing_payments; v_status text; v_result text;
begin
  insert into app.billing_provider_events (provider, event_key, event_type, provider_tx_id, tx_status,
                                           signature_valid, payload)
  values ('wompi', p_event_key, p_event_type, p_tx_id, p_tx_status, p_signature_valid, coalesce(p_payload, '{}'))
  on conflict (provider, event_key) do nothing
  returning id into v_event;
  if v_event is null then return 'duplicado'; end if;

  if not p_signature_valid then
    v_result := 'firma_invalida';
  else
    select * into v_pay from app.billing_payments
     where provider = 'wompi' and reference = p_reference for update;
    if not found then
      v_result := 'referencia_desconocida';
    elsif p_currency is distinct from 'COP' or p_amount_in_cents is distinct from v_pay.amount_cop::bigint * 100 then
      update app.billing_payments set status = 'error', provider_tx_id = coalesce(provider_tx_id, p_tx_id),
             note = 'El monto o la moneda de Wompi no coinciden con el cobro'
       where id = v_pay.id and status <> 'aprobado';
      v_result := 'monto_no_coincide';
    else
      v_status := case p_tx_status when 'APPROVED' then 'aprobado' when 'DECLINED' then 'rechazado'
                                   when 'VOIDED' then 'anulado' when 'ERROR' then 'error' else 'pendiente' end;
      if v_pay.status = 'aprobado' and v_status <> 'aprobado' then
        -- Un pago aprobado no se revierte por un aviso posterior: lo revisa staff.
        v_result := 'ignorado_ya_aprobado';
      else
        update app.billing_payments
           set status = v_status, provider_tx_id = p_tx_id,
               method = case when p_method in ('PSE','CARD','NEQUI','BANCOLOMBIA_TRANSFER','BANCOLOMBIA_QR')
                             then p_method else coalesce(method, 'OTRO') end,
               approved_at = case when v_status = 'aprobado' then coalesce(approved_at, now()) else approved_at end
         where id = v_pay.id;
        if v_status = 'aprobado' then perform app.billing_apply_payment(v_pay.id); end if;
        v_result := 'ok_' || v_status;
      end if;
    end if;
  end if;

  update app.billing_provider_events set processed_at = now(), result = v_result where id = v_event;
  return v_result;
end $$;
revoke all on function app.billing_wompi_event(text, text, boolean, text, text, text, bigint, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function app.billing_wompi_event(text, text, boolean, text, text, text, bigint, text, text, jsonb)
  to service_role;
