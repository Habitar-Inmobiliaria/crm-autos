-- =====================================================================
-- Sprint 1 · H-01 registro e invitaciones, H-03 aceptación legal, H-04 MFA
-- =====================================================================

alter table app.users alter column full_name set default '';

-- ---------------------------------------------------------------------
-- 1. Perfil de aplicación al crear el usuario en Supabase Auth
-- ---------------------------------------------------------------------
create or replace function app.handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  insert into app.users (id, email, full_name, phone)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'full_name', ''),
          new.raw_user_meta_data->>'phone')
  on conflict (id) do update set email = excluded.email;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_auth_user();

-- ---------------------------------------------------------------------
-- 2. Membresías sin filtro de MFA (solo para decidir a dónde enrutar)
--    Devuelve si falta MFA, sin exponer datos de la organización.
-- ---------------------------------------------------------------------
create or replace function app.my_memberships()
returns table (org_id uuid, org_name text, org_slug text, role app.member_role, needs_mfa boolean)
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select m.org_id, o.display_name, o.slug::text, m.role,
         (m.role in ('owner','admin') and not app.session_is_aal2())
    from app.memberships m join app.organizations o on o.id = m.org_id
   where m.user_id = app.current_user_id() and o.is_active
   order by m.created_at
$$;
grant execute on function app.my_memberships() to authenticated;

-- ---------------------------------------------------------------------
-- 3. Crear organización (H-01): org + membresía owner, atómico
-- ---------------------------------------------------------------------
create or replace function app.slug_is_valid(p_slug text) returns boolean
language sql immutable as $$
  select p_slug ~ '^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$'
     and p_slug !~ '--'
     and p_slug not in ('www','app','api','admin','panel','staff','soporte','ayuda','mail','correo',
                        'static','cdn','assets','auth','login','ingresar','registro','red','legal',
                        'blog','status','dev','test','pruebas','demo')
$$;

create or replace function app.create_organization(
  p_kind app.org_kind, p_display_name text, p_slug text, p_full_name text, p_phone text)
returns uuid
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  v_user uuid := app.current_user_id();
  v_org  uuid;
begin
  if v_user is null then raise exception 'Sesión requerida' using errcode = '42501'; end if;
  if p_kind = 'plataforma' then raise exception 'Tipo de organización no permitido' using errcode = '42501'; end if;
  if length(trim(coalesce(p_display_name,''))) < 2 then raise exception 'Nombre comercial requerido'; end if;
  if length(trim(coalesce(p_full_name,''))) < 3 then raise exception 'Tu nombre completo es requerido'; end if;
  if coalesce(p_phone,'') !~ '^\+57 ?3[0-9]{9}$' then raise exception 'Celular colombiano inválido (+57 3XXXXXXXXX)'; end if;
  if not app.slug_is_valid(lower(p_slug)) then raise exception 'Subdominio inválido o reservado'; end if;
  -- Freno al abuso: máximo 3 organizaciones propias por persona.
  if (select count(*) from app.memberships where user_id = v_user and role = 'owner') >= 3 then
    raise exception 'Límite de organizaciones alcanzado';
  end if;

  update app.users set full_name = trim(p_full_name), phone = replace(p_phone, ' ', '') where id = v_user;

  insert into app.organizations (kind, display_name, slug)
  values (p_kind, trim(p_display_name), lower(p_slug))
  returning id into v_org;

  insert into app.memberships (org_id, user_id, role) values (v_org, v_user, 'owner');
  return v_org;
end $$;
grant execute on function app.create_organization(app.org_kind, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 4. Invitaciones de un solo uso que vencen en 72 h (H-01)
-- ---------------------------------------------------------------------
create table app.org_invitations (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references app.organizations(id) on delete cascade,
  email           citext not null,
  role            app.member_role not null check (role <> 'owner'),
  token_sha256    text not null unique,                -- el token en claro nunca se guarda
  created_by      uuid not null references app.users(id),
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '72 hours',
  accepted_at     timestamptz,
  accepted_by     uuid references app.users(id),
  revoked_at      timestamptz
);
create index ix_invitations_org on app.org_invitations(org_id) where accepted_at is null and revoked_at is null;
alter table app.org_invitations enable row level security;
alter table app.org_invitations force row level security;
-- Sin la columna token_sha256: se concede por columnas, no por tabla.
grant select (id, org_id, email, role, created_by, created_at, expires_at, accepted_at, accepted_by, revoked_at)
  on app.org_invitations to authenticated;
grant all on app.org_invitations to service_role;
-- Owner/admin ven las invitaciones de su organización (sin el token).
create policy inv_admin_read on app.org_invitations for select to authenticated
  using (org_id in (select app.my_admin_org_ids()));

create or replace function app.create_invitation(p_org uuid, p_email text, p_role app.member_role)
returns text
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  v_user  uuid := app.current_user_id();
  v_mine  app.member_role;
  v_token text := encode(gen_random_bytes(32), 'hex');
begin
  if p_org not in (select app.my_admin_org_ids()) then
    raise exception 'Solo owner o admin con MFA pueden invitar' using errcode = '42501';
  end if;
  select role into v_mine from app.memberships where org_id = p_org and user_id = v_user;
  if p_role = 'owner' then raise exception 'No se puede invitar como owner' using errcode = '42501'; end if;
  if p_role = 'admin' and v_mine <> 'owner' then
    raise exception 'Solo el owner puede invitar administradores' using errcode = '42501';
  end if;
  if coalesce(p_email,'') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Correo inválido'; end if;
  if exists (select 1 from app.memberships m join app.users u on u.id = m.user_id
              where m.org_id = p_org and u.email = p_email::citext) then
    raise exception 'Esa persona ya es miembro';
  end if;
  if (select count(*) from app.org_invitations where org_id = p_org and accepted_at is null
        and revoked_at is null and expires_at > now()) >= 20 then
    raise exception 'Demasiadas invitaciones pendientes';
  end if;
  -- Una invitación viva por correo: la anterior se revoca.
  update app.org_invitations set revoked_at = now()
   where org_id = p_org and email = p_email::citext and accepted_at is null and revoked_at is null;

  insert into app.org_invitations (org_id, email, role, token_sha256, created_by)
  values (p_org, lower(p_email), p_role, encode(digest(v_token, 'sha256'), 'hex'), v_user);
  return v_token;
end $$;
grant execute on function app.create_invitation(uuid, text, app.member_role) to authenticated;

create or replace function app.revoke_invitation(p_invitation uuid) returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  update app.org_invitations set revoked_at = now()
   where id = p_invitation and accepted_at is null and revoked_at is null
     and org_id in (select app.my_admin_org_ids());
  if not found then raise exception 'Invitación no encontrada' using errcode = '42501'; end if;
end $$;
grant execute on function app.revoke_invitation(uuid) to authenticated;

-- Vista previa para la pantalla de invitación: qué organización invita.
create or replace function app.invitation_preview(p_token text)
returns table (org_name text, role app.member_role, email_hint text, expired boolean)
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select o.display_name, i.role,
         left(i.email::text, 2) || '•••@' || split_part(i.email::text, '@', 2),
         (i.expires_at <= now() or i.accepted_at is not null or i.revoked_at is not null)
    from app.org_invitations i join app.organizations o on o.id = i.org_id
   where i.token_sha256 = encode(digest(p_token, 'sha256'), 'hex')
$$;
grant execute on function app.invitation_preview(text) to authenticated;

create or replace function app.accept_invitation(p_token text) returns uuid
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  v_user  uuid := app.current_user_id();
  v_email citext;
  v_inv   app.org_invitations;
begin
  if v_user is null then raise exception 'Sesión requerida' using errcode = '42501'; end if;
  select * into v_inv from app.org_invitations
   where token_sha256 = encode(digest(coalesce(p_token,''), 'sha256'), 'hex')
   for update;
  if not found or v_inv.revoked_at is not null then raise exception 'Invitación inválida' using errcode = '42501'; end if;
  if v_inv.accepted_at is not null then raise exception 'Invitación ya usada' using errcode = '42501'; end if;
  if v_inv.expires_at <= now() then raise exception 'Invitación vencida' using errcode = '42501'; end if;
  select email into v_email from app.users where id = v_user;
  if v_email is distinct from v_inv.email then
    raise exception 'La invitación es para otro correo' using errcode = '42501';
  end if;

  insert into app.memberships (org_id, user_id, role) values (v_inv.org_id, v_user, v_inv.role)
  on conflict (org_id, user_id) do nothing;
  update app.org_invitations set accepted_at = now(), accepted_by = v_user where id = v_inv.id;
  return v_inv.org_id;
end $$;
grant execute on function app.accept_invitation(text) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Aceptación legal versionada (H-03)
-- ---------------------------------------------------------------------
-- Qué documentos exige cada rol. El owner firma por la organización.
create or replace function app.required_legal_kinds(p_role app.member_role)
returns app.legal_doc_kind[] language sql immutable as $$
  select case when p_role = 'owner'
    then array['terminos_saas','politica_datos','contrato_transmision','contrato_red_aliados']::app.legal_doc_kind[]
    else array['terminos_saas','politica_datos']::app.legal_doc_kind[] end
$$;

-- Versión vigente de cada tipo de documento.
create or replace view app.current_legal_documents with (security_barrier) as
select distinct on (kind) id, kind, version, body_sha256, effective_from
  from app.legal_documents
 where effective_from <= now()
 order by kind, effective_from desc;
grant select on app.current_legal_documents to anon, authenticated;

create or replace function app.pending_legal_documents(p_org uuid)
returns table (id uuid, kind app.legal_doc_kind, version text, body_markdown text, body_sha256 text)
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select d.id, d.kind, d.version, d.body_markdown, d.body_sha256
    from app.memberships m
    join app.current_legal_documents c on c.kind = any(app.required_legal_kinds(m.role))
    join app.legal_documents d on d.id = c.id
   where m.org_id = p_org and m.user_id = app.current_user_id()
     and not exists (select 1 from app.legal_acceptances a
                      where a.document_id = d.id and a.org_id = p_org and a.user_id = m.user_id)
   order by d.kind
$$;
grant execute on function app.pending_legal_documents(uuid) to authenticated;

-- Solo el servidor (service_role) registra la aceptación: así la IP y el
-- user-agent vienen del borde de Cloudflare y no del navegador.
create or replace function app.record_legal_acceptance(
  p_user uuid, p_org uuid, p_document_ids uuid[], p_ip inet, p_user_agent text)
returns int
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare n int;
begin
  if not exists (select 1 from app.memberships where org_id = p_org and user_id = p_user) then
    raise exception 'El usuario no pertenece a la organización' using errcode = '42501';
  end if;
  -- Solo se aceptan versiones vigentes (no se puede "aceptar" un borrador viejo).
  if exists (select 1 from unnest(p_document_ids) x(id)
              where x.id not in (select id from app.current_legal_documents)) then
    raise exception 'Documento no vigente';
  end if;
  insert into app.legal_acceptances (document_id, org_id, user_id, ip, user_agent)
  select x.id, p_org, p_user, p_ip, left(p_user_agent, 500) from unnest(p_document_ids) x(id)
  on conflict (document_id, org_id, user_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.record_legal_acceptance(uuid, uuid, uuid[], inet, text) from public, anon, authenticated;
grant execute on function app.record_legal_acceptance(uuid, uuid, uuid[], inet, text) to service_role;

-- Las aceptaciones son evidencia: no se editan ni se borran.
create trigger legal_acceptances_ro before update or delete on app.legal_acceptances
  for each row execute function app.trg_block_mutation();
create trigger audit_memberships after insert or update or delete on app.memberships
  for each row execute function app.trg_audit();
create trigger audit_invitations after insert or update or delete on app.org_invitations
  for each row execute function app.trg_audit();
