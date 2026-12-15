-- =====================================================================
-- Aliados: invitar negocios a la plataforma y entrar a la red (pedido de
-- sebas, 15 dic 2026).
--
-- Flujo:
--   1. Un owner/admin crea un enlace de invitación (/unete/<token>) y lo manda
--      por WhatsApp desde su propio celular. No guardamos el teléfono ni el
--      correo del invitado (Ley 1581: minimización); solo una etiqueta opcional
--      que el invitador escribe para reconocerla ("Juan, Autos del Café").
--   2. El invitado crea su cuenta y su organización, acepta los textos legales
--      (incluido el contrato de red) y pide entrar a la red.
--   3. Staff aprueba el ingreso solo si la identidad comercial está verificada
--      (Ley 1480 art. 53). Sin eso no ve ni es visto en la red.
-- =====================================================================

create table app.ally_invitations (
  id              uuid primary key default gen_random_uuid(),
  inviter_org_id  uuid not null references app.organizations(id) on delete cascade,
  created_by      uuid not null references app.users(id),
  label           text check (label is null or length(label) <= 80),
  token_sha256    text not null unique,              -- el token en claro nunca se guarda
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '14 days',
  accepted_org_id uuid references app.organizations(id),
  accepted_at     timestamptz,
  revoked_at      timestamptz
);
create index ix_ally_inv_org on app.ally_invitations(inviter_org_id);
alter table app.ally_invitations enable row level security;
alter table app.ally_invitations force row level security;
grant select (id, inviter_org_id, created_by, label, created_at, expires_at, accepted_org_id, accepted_at, revoked_at)
  on app.ally_invitations to authenticated;
grant all on app.ally_invitations to service_role;
create policy allyinv_admin_read on app.ally_invitations for select to authenticated
  using (inviter_org_id in (select app.my_admin_org_ids()));
create trigger audit_ally_invitations after insert or update or delete on app.ally_invitations
  for each row execute function app.trg_audit();

-- Quién invitó a quién (para comisiones de referido futuras y trazabilidad).
alter table app.network_members add column if not exists invited_by_org uuid references app.organizations(id);
alter table app.network_members add column if not exists requested_at timestamptz;
alter table app.network_members add column if not exists review_note text;
create trigger audit_network_members after insert or update or delete on app.network_members
  for each row execute function app.trg_audit();

-- La red del MVP es una sola (Armenia y alrededores).
create or replace function app.default_network_id() returns uuid
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select id from app.networks order by name limit 1
$$;

-- ---------------------------------------------------------------------
-- 1. Invitaciones
-- ---------------------------------------------------------------------
create or replace function app.create_ally_invitation(p_org uuid, p_label text default null)
returns text
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  v_user  uuid := app.current_user_id();
  v_token text := encode(gen_random_bytes(24), 'hex');
  v_label text := nullif(left(trim(coalesce(p_label, '')), 80), '');
begin
  if p_org is null or p_org not in (select app.my_admin_org_ids()) then
    raise exception 'Solo owner o admin con MFA pueden invitar aliados' using errcode = '42501';
  end if;
  if (select count(*) from app.ally_invitations where inviter_org_id = p_org and accepted_at is null
        and revoked_at is null and expires_at > now()) >= 30 then
    raise exception 'Tienes demasiadas invitaciones abiertas. Revoca alguna primero';
  end if;
  insert into app.ally_invitations (inviter_org_id, created_by, label, token_sha256)
  values (p_org, v_user, v_label, encode(digest(v_token, 'sha256'), 'hex'));
  return v_token;
end $$;
revoke all on function app.create_ally_invitation(uuid, text) from public, anon;
grant execute on function app.create_ally_invitation(uuid, text) to authenticated;

create or replace function app.revoke_ally_invitation(p_id uuid) returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  update app.ally_invitations set revoked_at = now()
   where id = p_id and accepted_at is null and revoked_at is null
     and inviter_org_id in (select app.my_admin_org_ids());
  if not found then raise exception 'Invitación no encontrada' using errcode = '42501'; end if;
end $$;
revoke all on function app.revoke_ally_invitation(uuid) from public, anon;
grant execute on function app.revoke_ally_invitation(uuid) to authenticated;

-- Vista previa pública de la invitación: solo el nombre comercial de quien invita.
create or replace function app.ally_invitation_preview(p_token text)
returns table (inviter_name text, valid boolean)
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select o.display_name,
         (i.expires_at > now() and i.accepted_at is null and i.revoked_at is null and o.is_active)
    from app.ally_invitations i join app.organizations o on o.id = i.inviter_org_id
   where i.token_sha256 = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;
revoke all on function app.ally_invitation_preview(text) from public;
grant execute on function app.ally_invitation_preview(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Pedir ingreso a la red
-- ---------------------------------------------------------------------
create or replace function app.request_network_join(p_org uuid, p_token text default null)
returns text
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  v_net    uuid := app.default_network_id();
  v_inv    app.ally_invitations;
  v_status text;
  v_acc    uuid;
begin
  if p_org is null or p_org not in (select app.my_admin_org_ids()) then
    raise exception 'Solo owner o admin con MFA pueden pedir el ingreso a la red' using errcode = '42501';
  end if;
  if v_net is null then raise exception 'No hay red configurada'; end if;

  -- El contrato de red vigente debe estar aceptado por la organización.
  select a.id into v_acc
    from app.legal_acceptances a
    join app.current_legal_documents c on c.id = a.document_id and c.kind = 'contrato_red_aliados'
   where a.org_id = p_org
   order by a.accepted_at desc nulls last limit 1;
  if v_acc is null then
    raise exception 'Primero acepta el contrato de la red de aliados' using errcode = '42501';
  end if;

  if p_token is not null and length(p_token) > 0 then
    select * into v_inv from app.ally_invitations
     where token_sha256 = encode(digest(p_token, 'sha256'), 'hex') for update;
    if found and v_inv.accepted_at is null and v_inv.revoked_at is null and v_inv.expires_at > now()
       and v_inv.inviter_org_id <> p_org then
      update app.ally_invitations set accepted_at = now(), accepted_org_id = p_org where id = v_inv.id;
    else
      v_inv := null;
    end if;
  end if;

  select status into v_status from app.network_members where network_id = v_net and org_id = p_org;
  if v_status in ('activo', 'pendiente') then return v_status; end if;
  if v_status = 'suspendido' then
    raise exception 'Tu organización está suspendida en la red. Escribe a soporte' using errcode = '42501';
  end if;

  insert into app.network_members (network_id, org_id, status, contract_acceptance_id, invited_by_org, requested_at)
  values (v_net, p_org, 'pendiente', v_acc, v_inv.inviter_org_id, now())
  on conflict (network_id, org_id) do update
    set status = 'pendiente', contract_acceptance_id = excluded.contract_acceptance_id,
        invited_by_org = coalesce(app.network_members.invited_by_org, excluded.invited_by_org),
        requested_at = now(), review_note = null;
  return 'pendiente';
end $$;
revoke all on function app.request_network_join(uuid, text) from public, anon;
grant execute on function app.request_network_join(uuid, text) to authenticated;

create or replace function app.my_network_status(p_org uuid)
returns table (status text, review_note text, joined_at timestamptz)
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select m.status, m.review_note, m.joined_at
    from app.network_members m
   where m.network_id = app.default_network_id() and m.org_id = p_org
     and p_org in (select app.my_org_ids())
$$;
revoke all on function app.my_network_status(uuid) from public, anon;
grant execute on function app.my_network_status(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Revisión de staff
-- ---------------------------------------------------------------------
create or replace function app.staff_network_queue()
returns table (org_id uuid, display_name text, kind app.org_kind, kyc_status text,
               status text, requested_at timestamptz, invited_by text)
language plpgsql stable security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if not app.is_staff() then raise exception 'Solo staff' using errcode = '42501'; end if;
  return query
  select o.id, o.display_name, o.kind, o.kyc_status::text, m.status, m.requested_at, inv.display_name
    from app.network_members m
    join app.organizations o on o.id = m.org_id
    left join app.organizations inv on inv.id = m.invited_by_org
   where m.network_id = app.default_network_id()
   order by (m.status = 'pendiente') desc, m.requested_at;
end $$;
revoke all on function app.staff_network_queue() from public, anon;
grant execute on function app.staff_network_queue() to authenticated;

create or replace function app.staff_review_network(p_org uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare v_net uuid := app.default_network_id();
begin
  if not app.is_staff() then raise exception 'Solo staff' using errcode = '42501'; end if;
  if p_approve then
    if (select kyc_status from app.organizations where id = p_org) <> 'verificado' then
      raise exception 'Primero verifica la identidad comercial (art. 53)';
    end if;
    update app.network_members set status = 'activo', joined_at = now(), review_note = null
     where network_id = v_net and org_id = p_org and status = 'pendiente';
  else
    if length(trim(coalesce(p_note, ''))) < 10 then raise exception 'Escribe el motivo (mínimo 10 caracteres)'; end if;
    update app.network_members set status = 'retirado', review_note = trim(p_note)
     where network_id = v_net and org_id = p_org and status in ('pendiente', 'activo');
  end if;
  if not found then raise exception 'No hay solicitud para esa organización'; end if;
end $$;
revoke all on function app.staff_review_network(uuid, boolean, text) from public, anon;
grant execute on function app.staff_review_network(uuid, boolean, text) to authenticated;
