-- =====================================================================
-- Sprint 3 · Identificación comercial del aliado (H-02) y revisión de
-- staff (H-25). Sin identidad verificada nada se publica (art. 53).
-- =====================================================================

alter table app.org_identity add column if not exists submitted_at timestamptz;

-- ---------------------------------------------------------------------
-- 1. Qué puede escribir el aliado: solo sus datos y soportes, y solo
--    mientras no esté enviada a revisión ni verificada. verified_at,
--    verified_by y rejection_note los escribe únicamente staff.
-- ---------------------------------------------------------------------
revoke insert, update on app.org_identity from authenticated;
grant insert (org_id, legal_name, doc_type, doc_number, address, city_code, phone, email,
              rut_file_id, chamber_cert_file_id, chamber_cert_date, id_doc_file_id)
  on app.org_identity to authenticated;
grant update (legal_name, doc_type, doc_number, address, city_code, phone, email,
              rut_file_id, chamber_cert_file_id, chamber_cert_date, id_doc_file_id)
  on app.org_identity to authenticated;

drop policy if exists identity_update on app.org_identity;
create policy identity_update on app.org_identity for update to authenticated
  using (org_id in (select app.my_admin_org_ids()) and verified_at is null and submitted_at is null)
  with check (org_id in (select app.my_admin_org_ids()) and verified_at is null and submitted_at is null);

-- Formato y soportes de la misma organización con el propósito correcto.
create or replace function app.trg_identity_guard() returns trigger
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare
  f record;
begin
  new.legal_name := trim(new.legal_name);
  new.doc_number := regexp_replace(new.doc_number, '[^0-9-]', '', 'g');
  new.phone := replace(new.phone, ' ', '');
  new.address := trim(new.address);
  if length(new.legal_name) < 3 then raise exception 'Nombre o razón social requerido'; end if;
  if new.doc_type = 'NIT' and new.doc_number !~ '^[0-9]{9}-?[0-9]$' then
    raise exception 'NIT inválido: 9 dígitos y dígito de verificación (ej. 900123456-7)';
  end if;
  if new.doc_type <> 'NIT' and new.doc_number !~ '^[0-9]{5,12}$' then
    raise exception 'Número de documento inválido';
  end if;
  if new.phone !~ '^\+57(3[0-9]{9}|60[0-9]{8})$' then
    raise exception 'Teléfono colombiano inválido (+57 3XXXXXXXXX o fijo +57 60X XXXXXXX)';
  end if;
  if length(new.address) < 5 then raise exception 'Dirección requerida'; end if;

  for f in
    select * from (values (new.rut_file_id, 'rut'), (new.chamber_cert_file_id, 'camara_comercio'),
                          (new.id_doc_file_id, 'identidad')) as t(file_id, purpose)
     where file_id is not null
  loop
    if not exists (select 1 from app.files where id = f.file_id and org_id = new.org_id and purpose = f.purpose) then
      raise exception 'El soporte % no pertenece a esta organización o no es del tipo correcto', f.purpose;
    end if;
  end loop;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists identity_guard on app.org_identity;
create trigger identity_guard before insert or update on app.org_identity
  for each row execute function app.trg_identity_guard();

-- ---------------------------------------------------------------------
-- 2. Enviar a revisión (owner/admin con MFA)
-- ---------------------------------------------------------------------
create or replace function app.submit_identity(p_org uuid) returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
declare i app.org_identity;
begin
  if p_org not in (select app.my_admin_org_ids()) then
    raise exception 'Solo owner o admin con MFA puede enviar la identidad' using errcode = '42501';
  end if;
  select * into i from app.org_identity where org_id = p_org;
  if i.org_id is null then raise exception 'Primero guarda los datos de identificación'; end if;
  if i.verified_at is not null then raise exception 'La identidad ya está verificada'; end if;
  if i.submitted_at is not null then raise exception 'La identidad ya está en revisión'; end if;
  if i.rut_file_id is null then raise exception 'Falta el RUT'; end if;
  if i.id_doc_file_id is null then raise exception 'Falta el documento de identidad del representante'; end if;
  if i.doc_type = 'NIT' and (i.chamber_cert_file_id is null or i.chamber_cert_date is null) then
    raise exception 'Falta el certificado de cámara de comercio y su fecha';
  end if;
  if i.chamber_cert_date is not null and i.chamber_cert_date < current_date - 90 then
    raise exception 'El certificado de cámara de comercio tiene más de 90 días';
  end if;

  update app.org_identity set submitted_at = now(), rejection_note = null where org_id = p_org;
  update app.organizations set kyc_status = 'en_revision' where id = p_org;
end $$;
revoke all on function app.submit_identity(uuid) from public, anon;
grant execute on function app.submit_identity(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Revisión de staff (H-25). Siempre con MFA (is_staff lo exige).
-- ---------------------------------------------------------------------
create or replace function app.staff_review_identity(p_org uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if not app.is_staff() then raise exception 'Solo staff' using errcode = '42501'; end if;
  if not exists (select 1 from app.org_identity where org_id = p_org and submitted_at is not null and verified_at is null) then
    raise exception 'No hay una identidad en revisión para esa organización';
  end if;
  if p_approve then
    update app.org_identity
       set verified_at = now(), verified_by = app.current_user_id(), rejection_note = null
     where org_id = p_org;
    update app.organizations set kyc_status = 'verificado' where id = p_org;
  else
    if length(trim(coalesce(p_note, ''))) < 10 then
      raise exception 'Explica al aliado qué debe corregir (mínimo 10 caracteres)';
    end if;
    update app.org_identity
       set submitted_at = null, rejection_note = trim(p_note), verified_by = app.current_user_id()
     where org_id = p_org;
    update app.organizations set kyc_status = 'rechazado' where id = p_org;
  end if;
end $$;
revoke all on function app.staff_review_identity(uuid, boolean, text) from public, anon;
grant execute on function app.staff_review_identity(uuid, boolean, text) to authenticated;

-- Suspender por fraude o reporte: la publicación se apaga de inmediato
-- (las vistas públicas y de red exigen 'verificado'). Para volver, el
-- aliado debe pasar otra revisión.
create or replace function app.staff_suspend_org(p_org uuid, p_note text) returns void
language plpgsql security definer set search_path = app, extensions, public, pg_temp as $$
begin
  if not app.is_staff() then raise exception 'Solo staff' using errcode = '42501'; end if;
  if length(trim(coalesce(p_note, ''))) < 10 then raise exception 'Escribe el motivo de la suspensión'; end if;
  update app.org_identity
     set verified_at = null, submitted_at = null, rejection_note = trim(p_note), verified_by = app.current_user_id()
   where org_id = p_org;
  update app.organizations set kyc_status = 'suspendido' where id = p_org;
end $$;
revoke all on function app.staff_suspend_org(uuid, text) from public, anon;
grant execute on function app.staff_suspend_org(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 4. La red también exige identidad vigente: una organización suspendida
--    desaparece de la red, no solo de la web.
-- ---------------------------------------------------------------------
create or replace view app.network_vehicles with (security_barrier) as
select v.id, v.org_id, o.display_name as org_name,
       v.version_id, v.model_year, v.vehicle_class, v.service_type, v.color,
       v.mileage_km, v.features, v.price_cop, v.negotiable, v.accepts_tradein,
       v.financeable, v.ally_commission_pct, v.ally_commission_fixed_cop,
       v.status, v.location_city_code, v.location_zone, v.description,
       v.plate_last_char, v.published_at
  from app.vehicles v
  join app.organizations o on o.id = v.org_id
 where v.visibility in ('red','publica')
   and v.status in ('disponible','separado')
   and o.is_active
   and o.kyc_status = 'verificado'
   and v.org_id in (select app.my_network_org_ids());
