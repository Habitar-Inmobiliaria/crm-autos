-- =====================================================================
-- Sugerencias de funcionalidad (pedido de sebas, 15 dic 2026).
-- Cualquier miembro propone una idea; staff la revisa y responde.
-- La idea se entrega sin contraprestación (lo dice el formulario y lo
-- debe recoger el texto de términos revisado por abogado).
-- =====================================================================

create table app.feature_suggestions (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references app.organizations(id) on delete cascade,
  user_id     uuid not null references app.users(id),
  category    text not null check (category in ('inventario','red','ficha_web','clientes','reportes','otro')),
  title       text not null check (length(title) between 5 and 120),
  body        text not null check (length(body) between 10 and 2000),
  status      text not null default 'recibida'
              check (status in ('recibida','en_estudio','planeada','hecha','descartada')),
  staff_note  text check (staff_note is null or length(staff_note) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index ix_suggestions_org on app.feature_suggestions(org_id, created_at desc);
alter table app.feature_suggestions enable row level security;
alter table app.feature_suggestions force row level security;

grant select on app.feature_suggestions to authenticated;
grant insert (org_id, category, title, body) on app.feature_suggestions to authenticated;
grant all on app.feature_suggestions to service_role;

-- Los miembros ven las sugerencias de su organización; staff ve todas.
create policy sugg_read on app.feature_suggestions for select to authenticated
  using (org_id in (select app.my_org_ids()) or app.is_staff());
-- Solo se crea a nombre propio y de una organización a la que perteneces.
create policy sugg_insert on app.feature_suggestions for insert to authenticated
  with check (org_id in (select app.my_org_ids()) and user_id = app.current_user_id());

alter table app.feature_suggestions alter column user_id set default app.current_user_id();

-- Freno al abuso: 10 sugerencias por persona al día.
create or replace function app.trg_suggestion_limit() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  new.title := trim(new.title);
  new.body := trim(new.body);
  if (select count(*) from app.feature_suggestions
       where user_id = new.user_id and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Llegaste al límite de 10 sugerencias por día';
  end if;
  return new;
end $$;
create trigger suggestion_limit before insert on app.feature_suggestions
  for each row execute function app.trg_suggestion_limit();

create or replace function app.staff_update_suggestion(p_id uuid, p_status text, p_note text default null)
returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if not app.is_staff() then raise exception 'Solo staff' using errcode = '42501'; end if;
  update app.feature_suggestions
     set status = p_status, staff_note = nullif(trim(coalesce(p_note, '')), ''), updated_at = now()
   where id = p_id;
  if not found then raise exception 'Sugerencia no encontrada'; end if;
end $$;
revoke all on function app.staff_update_suggestion(uuid, text, text) from public, anon;
grant execute on function app.staff_update_suggestion(uuid, text, text) to authenticated;
