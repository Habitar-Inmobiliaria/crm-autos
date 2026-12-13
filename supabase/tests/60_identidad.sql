-- =====================================================================
-- Sprint 3 · Identificación comercial (H-02) y revisión de staff (H-25).
-- Organización C (pendiente) completa su identidad; staff la revisa.
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

insert into app.files (id, org_id, storage_key, mime, purpose) values
 ('f0c00000-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-00000000000c', 'org/c/rut.pdf', 'application/pdf', 'rut'),
 ('f0c00000-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-00000000000c', 'org/c/cc.pdf', 'application/pdf', 'identidad'),
 ('f0c00000-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-00000000000c', 'org/c/cam.pdf', 'application/pdf', 'camara_comercio'),
 ('f0a00000-0000-0000-0000-0000000000f1', 'aaaaaaaa-0000-0000-0000-00000000000a', 'org/a/rut.pdf', 'application/pdf', 'rut')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 1. El owner de C llena su identidad (con MFA)
-- ---------------------------------------------------------------------
select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$insert into app.org_identity (org_id, legal_name, doc_type, doc_number, address, city_code, phone, email)
  values ('cccccccc-0000-0000-0000-00000000000c', 'Motor C SAS', 'NIT', '12345', 'Cra 1 # 2-3', '63001', '+573001112233', 'c@c.co')$$,
  'NIT con formato inválido');
select tst.must_fail($$insert into app.org_identity (org_id, legal_name, doc_type, doc_number, address, city_code, phone, email, verified_at)
  values ('cccccccc-0000-0000-0000-00000000000c', 'Motor C SAS', 'NIT', '9001234567', 'Cra 1 # 2-3', '63001', '+573001112233', 'c@c.co', now())$$,
  'el aliado se auto-verifica al insertar');
insert into app.org_identity (org_id, legal_name, doc_type, doc_number, address, city_code, phone, email)
values ('cccccccc-0000-0000-0000-00000000000c', ' Motor C SAS ', 'NIT', '900.123.456-7', 'Cra 1 # 2-3', '63001', '+57 300 111 2233', 'c@c.co');
select tst.must_fail($$update app.org_identity set rut_file_id = 'f0a00000-0000-0000-0000-0000000000f1'
  where org_id = 'cccccccc-0000-0000-0000-00000000000c'$$, 'usar el RUT de otra organización');
select tst.must_fail($$update app.org_identity set rut_file_id = 'f0c00000-0000-0000-0000-000000000002'
  where org_id = 'cccccccc-0000-0000-0000-00000000000c'$$, 'usar la cédula como RUT');
select tst.must_fail($$update app.org_identity set verified_at = now() where org_id = 'cccccccc-0000-0000-0000-00000000000c'$$,
  'el aliado se auto-verifica al editar');
select tst.must_fail($$update app.org_identity set rejection_note = 'x' where org_id = 'cccccccc-0000-0000-0000-00000000000c'$$,
  'el aliado escribe la nota de staff');
select tst.must_fail($$select app.submit_identity('cccccccc-0000-0000-0000-00000000000c')$$, 'enviar sin soportes');
update app.org_identity set rut_file_id = 'f0c00000-0000-0000-0000-000000000001', id_doc_file_id = 'f0c00000-0000-0000-0000-000000000002'
 where org_id = 'cccccccc-0000-0000-0000-00000000000c';
select tst.must_fail($$select app.submit_identity('cccccccc-0000-0000-0000-00000000000c')$$, 'NIT sin cámara de comercio');
update app.org_identity set chamber_cert_file_id = 'f0c00000-0000-0000-0000-000000000003', chamber_cert_date = current_date - 100
 where org_id = 'cccccccc-0000-0000-0000-00000000000c';
select tst.must_fail($$select app.submit_identity('cccccccc-0000-0000-0000-00000000000c')$$, 'cámara de comercio vencida');
update app.org_identity set chamber_cert_date = current_date - 5 where org_id = 'cccccccc-0000-0000-0000-00000000000c';
do $$ begin
  assert (select doc_number from app.org_identity where org_id = 'cccccccc-0000-0000-0000-00000000000c') = '900123456-7', 'No normalizó el NIT';
  assert (select phone from app.org_identity where org_id = 'cccccccc-0000-0000-0000-00000000000c') = '+573001112233', 'No normalizó el teléfono';
end $$;
select app.submit_identity('cccccccc-0000-0000-0000-00000000000c');
select tst.must_fail($$select app.submit_identity('cccccccc-0000-0000-0000-00000000000c')$$, 'enviar dos veces');
do $$ declare n int; begin
  update app.org_identity set address = 'Otra dirección 123' where org_id = 'cccccccc-0000-0000-0000-00000000000c';
  get diagnostics n = row_count; assert n = 0, 'Editó la identidad mientras está en revisión';
end $$;
select tst.must_fail($$select app.staff_review_identity('cccccccc-0000-0000-0000-00000000000c', true)$$, 'el aliado aprueba su identidad');

-- Sin MFA, el owner no puede enviar (otra org, para no depender del estado).
reset role; select tst.act_as('c1000000-0000-0000-0000-000000000001', 'aal1'); set role authenticated;
select tst.must_fail($$select app.submit_identity('cccccccc-0000-0000-0000-00000000000c')$$, 'enviar sin MFA');

-- ---------------------------------------------------------------------
-- 2. Staff revisa: sin MFA no puede; rechaza con nota; luego aprueba
-- ---------------------------------------------------------------------
reset role; select tst.act_as('e1000000-0000-0000-0000-000000000001', 'aal1'); set role authenticated;
select tst.must_fail($$select app.staff_review_identity('cccccccc-0000-0000-0000-00000000000c', true)$$, 'staff sin MFA aprueba');
reset role; select tst.act_as('e1000000-0000-0000-0000-000000000001', 'aal2'); set role authenticated;
select tst.must_fail($$select app.staff_review_identity('cccccccc-0000-0000-0000-00000000000c', false, 'no')$$, 'rechazar sin explicar');
select app.staff_review_identity('cccccccc-0000-0000-0000-00000000000c', false, 'El RUT no corresponde a la razón social');
reset role;
do $$ begin
  assert (select kyc_status from app.organizations where id = 'cccccccc-0000-0000-0000-00000000000c') = 'rechazado', 'No quedó rechazado';
  assert (select submitted_at is null and rejection_note is not null from app.org_identity where org_id = 'cccccccc-0000-0000-0000-00000000000c'),
    'El rechazo no devuelve la identidad al aliado con la nota';
end $$;

-- El aliado corrige y reenvía; la nota se limpia.
select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
update app.org_identity set legal_name = 'Motor C S.A.S.' where org_id = 'cccccccc-0000-0000-0000-00000000000c';
select app.submit_identity('cccccccc-0000-0000-0000-00000000000c');
reset role; select tst.act_as('e1000000-0000-0000-0000-000000000001', 'aal2'); set role authenticated;
select app.staff_review_identity('cccccccc-0000-0000-0000-00000000000c', true);
reset role;
do $$ begin
  assert (select kyc_status from app.organizations where id = 'cccccccc-0000-0000-0000-00000000000c') = 'verificado', 'No quedó verificado';
  assert (select verified_at is not null and verified_by = 'e1000000-0000-0000-0000-000000000001' and rejection_note is null
            from app.org_identity where org_id = 'cccccccc-0000-0000-0000-00000000000c'), 'Faltan los datos de la verificación';
  assert exists (select 1 from app.audit_log where table_name = 'org_identity' and action = 'UPDATE'
                 and new_data->>'verified_at' is not null), 'La verificación no quedó en auditoría';
end $$;

-- Verificada, ya no se edita.
select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ declare n int; begin
  update app.org_identity set phone = '+573009999999' where org_id = 'cccccccc-0000-0000-0000-00000000000c';
  get diagnostics n = row_count; assert n = 0, 'Editó una identidad verificada';
end $$;

-- ---------------------------------------------------------------------
-- 3. Suspensión: A desaparece de la web y de la red de inmediato
-- ---------------------------------------------------------------------
reset role;
update app.vehicles set visibility = 'publica', status = 'disponible' where id = '0a000000-0000-0000-0000-0000000000a1';
select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.network_vehicles where org_id = ''aaaaaaaa-0000-0000-0000-00000000000a''') = 1, 'B no ve a A antes de suspender';
end $$;
reset role; select tst.act_as('e1000000-0000-0000-0000-000000000001', 'aal2'); set role authenticated;
select app.staff_suspend_org('aaaaaaaa-0000-0000-0000-00000000000a', 'Reporte de fraude en revisión');
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count('select 1 from app.network_vehicles where org_id = ''aaaaaaaa-0000-0000-0000-00000000000a''') = 0, 'La red muestra una organización suspendida';
  assert tst.count('select 1 from app.public_vehicles where org_id = ''aaaaaaaa-0000-0000-0000-00000000000a''') = 0, 'La web muestra una organización suspendida';
end $$;
reset role;

\echo '✔ 60_identidad: OK'
