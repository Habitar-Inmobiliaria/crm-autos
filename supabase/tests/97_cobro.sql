-- Cobro: cupos de usuarios, estados por mora, solo lectura, pago manual y Wompi.
-- Usa los datos de 10_aislamiento.sql. C (compraventa) tiene solo a su dueño.
\set QUIET on
set client_min_messages = warning;

create temp table ctx (k text primary key, v text);
grant all on ctx to authenticated, service_role;

-- 1. Toda organización nace con plan y en prueba.
do $$ begin
  assert (select count(*) from app.org_billing where org_id in ('aaaaaaaa-0000-0000-0000-00000000000a',
          'bbbbbbbb-0000-0000-0000-00000000000b','cccccccc-0000-0000-0000-00000000000c') and status = 'prueba') = 3,
    'Las organizaciones no nacieron en prueba';
  assert (select plan_code from app.org_billing where org_id = 'bbbbbbbb-0000-0000-0000-00000000000b') = 'comisionista',
    'B debió quedar en el plan comisionista';
end $$;

-- B no ve el estado ni los cobros de C; nadie escribe directo en las tablas.
select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$ begin
  assert tst.count($q$select 1 from app.org_billing where org_id = 'cccccccc-0000-0000-0000-00000000000c'$q$) = 0, 'B ve el cobro de C';
  assert tst.count('select 1 from app.billing_plans') >= 2, 'Los planes deben ser visibles';
end $$;
select tst.must_fail($$update app.org_billing set extra_seats = 50$$, 'editar cupos directo');
select tst.must_fail($$update app.billing_plans set base_price_cop = 1$$, 'editar precio directo');
select tst.must_fail($$select app.staff_upsert_plan('gratis', 'Gratis', 0, 99, 0)$$, 'aliado crea plan');
select tst.must_fail($$select * from app.billing_wompi_event('x', 't', true, 'r', 'tx', 'APPROVED', 1, 'COP', 'PSE', '{}')$$, 'aliado simula aviso de Wompi');

-- 2. Cupos: C tiene 3 incluidos (su dueño + 2 invitaciones).
reset role; select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
select app.create_invitation('cccccccc-0000-0000-0000-00000000000c', 'uno@c.co', 'asesor');
select app.create_invitation('cccccccc-0000-0000-0000-00000000000c', 'dos@c.co', 'asesor');
select tst.must_fail($$select app.create_invitation('cccccccc-0000-0000-0000-00000000000c', 'tres@c.co', 'asesor')$$, 'superar los cupos');
select tst.must_fail($$select app.billing_set_extra_seats('aaaaaaaa-0000-0000-0000-00000000000a', 5)$$, 'cambiar cupos de otra org');
reset role; select tst.act_as('c1000000-0000-0000-0000-000000000001', 'aal1'); set role authenticated;
select tst.must_fail($$select app.billing_set_extra_seats('cccccccc-0000-0000-0000-00000000000c', 1)$$, 'dueño sin MFA compra cupos');
reset role; select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
select app.billing_set_extra_seats('cccccccc-0000-0000-0000-00000000000c', 1);
select app.create_invitation('cccccccc-0000-0000-0000-00000000000c', 'tres@c.co', 'asesor');
select tst.must_fail($$select app.billing_set_extra_seats('cccccccc-0000-0000-0000-00000000000c', 0)$$, 'bajar cupos por debajo del uso');
do $$ begin
  assert (select cap = 4 and members = 1 and pending_invites = 3 from app.org_seat_usage('cccccccc-0000-0000-0000-00000000000c')),
    'Uso de cupos mal calculado';
end $$;

-- Una membresía directa también respeta el cupo (como superusuario, igual corre el trigger).
reset role;
insert into auth.users (id, email) values ('c2000000-0000-0000-0000-000000000002', 'x1@c.co'),
  ('c3000000-0000-0000-0000-000000000003', 'x2@c.co'), ('c4000000-0000-0000-0000-000000000004', 'x3@c.co'),
  ('c5000000-0000-0000-0000-000000000005', 'x4@c.co');
insert into app.memberships (org_id, user_id, role) values
  ('cccccccc-0000-0000-0000-00000000000c', 'c2000000-0000-0000-0000-000000000002', 'asesor'),
  ('cccccccc-0000-0000-0000-00000000000c', 'c3000000-0000-0000-0000-000000000003', 'asesor'),
  ('cccccccc-0000-0000-0000-00000000000c', 'c4000000-0000-0000-0000-000000000004', 'asesor');
select tst.must_fail($$insert into app.memberships (org_id, user_id, role)
  values ('cccccccc-0000-0000-0000-00000000000c', 'c5000000-0000-0000-0000-000000000005', 'asesor')$$, 'quinto miembro con 4 cupos');
delete from app.memberships where org_id = 'cccccccc-0000-0000-0000-00000000000c' and user_id <> 'c1000000-0000-0000-0000-000000000001';

-- 3. Staff emite el cobro de C con el precio vigente (IVA en 0 por defecto).
select tst.act_as('e1000000-0000-0000-0000-000000000001'); set role authenticated;
insert into ctx values ('inv_c', app.billing_issue_invoice('cccccccc-0000-0000-0000-00000000000c', current_date)::text);
select tst.must_fail($$select app.billing_issue_invoice('cccccccc-0000-0000-0000-00000000000c', current_date)$$, 'dos cobros del mismo periodo');
-- Cambiar el precio no altera el cobro ya emitido.
select app.staff_upsert_plan('compraventa', 'Compraventa', 300000, 3, 40000, 1, '{compraventa,concesionario_usados}');
reset role;
do $$ begin
  assert (select total_cop = 249000 + 29000 and iva_cop = 0 and status = 'pendiente' and number like 'C-%'
            from app.billing_invoices where id = (select v from ctx where k = 'inv_c')::uuid), 'Cobro mal calculado o no congelado';
end $$;

-- 4. Vencido hace 10 días: con 7 de gracia, C queda en solo lectura.
update app.billing_invoices set due_at = now() - interval '10 days' where id = (select v from ctx where k = 'inv_c')::uuid;
select tst.act_as('e1000000-0000-0000-0000-000000000001'); set role authenticated;
select app.staff_billing_refresh_all();
reset role;
do $$ begin
  assert (select status from app.org_billing where org_id = 'cccccccc-0000-0000-0000-00000000000c') = 'solo_lectura', 'C no quedó en solo lectura';
  assert (select status from app.billing_invoices where id = (select v from ctx where k = 'inv_c')::uuid) = 'vencido', 'El cobro no quedó vencido';
  assert (select status from app.org_billing where org_id = 'aaaaaaaa-0000-0000-0000-00000000000a') = 'prueba', 'A no debió cambiar';
end $$;
-- En solo lectura no se crea nada (ni como superusuario con sesión de C1).
select tst.act_as('c1000000-0000-0000-0000-000000000001');
select tst.must_fail($$insert into app.files (org_id, storage_key, mime, purpose)
  values ('cccccccc-0000-0000-0000-00000000000c', 'org/c/z.webp', 'image/webp', 'foto')$$, 'subir archivo en solo lectura');
set role authenticated;
select tst.must_fail($$select app.create_invitation('cccccccc-0000-0000-0000-00000000000c', 'otro@c.co', 'asesor')$$, 'invitar en solo lectura');
do $$ begin assert not app.org_is_writable('cccccccc-0000-0000-0000-00000000000c'), 'C debería estar bloqueada'; end $$;

-- 5. Pago con Wompi: el dueño abre el intento; B no puede.
insert into ctx select 'ref_c', reference from app.billing_create_checkout((select v from ctx where k = 'inv_c')::uuid);
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$select * from app.billing_create_checkout((select v from ctx where k = 'inv_c')::uuid)$$, 'B paga el cobro de C');

-- El Worker (service_role) registra los avisos.
reset role; select set_config('request.jwt.claims', '', false); set role service_role;
do $$
declare r text; v_ref text := (select v from ctx where k = 'ref_c');
begin
  r := app.billing_wompi_event('ev-0', 'transaction.updated', false, v_ref, 'tx-1', 'APPROVED', 27800000, 'COP', 'PSE', '{}');
  assert r = 'firma_invalida', 'Aceptó una firma inválida: ' || r;
  r := app.billing_wompi_event('ev-1', 'transaction.updated', true, v_ref, 'tx-1', 'APPROVED', 100, 'COP', 'PSE', '{}');
  assert r = 'monto_no_coincide', 'Aceptó un monto distinto: ' || r;
  r := app.billing_wompi_event('ev-2', 'transaction.updated', true, v_ref, 'tx-1', 'APPROVED', 27800000, 'COP', 'PSE', '{}');
  assert r = 'ok_aprobado', 'No aprobó el pago: ' || r;
  r := app.billing_wompi_event('ev-2', 'transaction.updated', true, v_ref, 'tx-1', 'APPROVED', 27800000, 'COP', 'PSE', '{}');
  assert r = 'duplicado', 'Procesó dos veces el mismo aviso: ' || r;
  r := app.billing_wompi_event('ev-3', 'transaction.updated', true, v_ref, 'tx-1', 'DECLINED', 27800000, 'COP', 'PSE', '{}');
  assert r = 'ignorado_ya_aprobado', 'Un aviso tardío revirtió el pago: ' || r;
  r := app.billing_wompi_event('ev-4', 'transaction.updated', true, 'C-999999-nada', 'tx-9', 'APPROVED', 100, 'COP', 'PSE', '{}');
  assert r = 'referencia_desconocida', 'Aceptó una referencia inventada: ' || r;
end $$;
reset role;
do $$ begin
  assert (select status from app.billing_invoices where id = (select v from ctx where k = 'inv_c')::uuid) = 'pagado', 'El cobro no quedó pagado';
  assert (select status = 'al_dia' and paid_through >= current_date from app.org_billing
           where org_id = 'cccccccc-0000-0000-0000-00000000000c'), 'C no volvió a estar al día';
  assert app.org_is_writable('cccccccc-0000-0000-0000-00000000000c'), 'C sigue bloqueada después de pagar';
  assert (select method = 'PSE' from app.billing_payments where reference = (select v from ctx where k = 'ref_c')), 'No guardó el medio';
end $$;

-- 6. Subir un cupo con el periodo pagado genera prorrateo para el siguiente cobro.
select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
select app.billing_set_extra_seats('cccccccc-0000-0000-0000-00000000000c', 2);
reset role;
do $$ begin
  assert (select count(*) from app.billing_adjustments where org_id = 'cccccccc-0000-0000-0000-00000000000c' and invoice_id is null
            and amount_cop > 0) = 1, 'No generó el prorrateo';
end $$;

-- 7. Pago manual de staff para B.
select tst.act_as('e1000000-0000-0000-0000-000000000001'); set role authenticated;
insert into ctx values ('inv_b', app.billing_issue_invoice('bbbbbbbb-0000-0000-0000-00000000000b', current_date)::text);
select tst.must_fail($$select app.staff_record_manual_payment((select v from ctx where k = 'inv_b')::uuid, 89000, 'BITCOIN', 'Pago raro')$$, 'medio inválido');
select app.staff_record_manual_payment((select v from ctx where k = 'inv_b')::uuid, 89000, 'TRANSFERENCIA', 'Bancolombia 15 dic, comprobante 123');
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$select app.staff_record_manual_payment((select v from ctx where k = 'inv_b')::uuid, 1, 'EFECTIVO', 'Me lo pago yo')$$, 'aliado registra su propio pago');
do $$ begin
  assert (select status from app.billing_invoices where id = (select v from ctx where k = 'inv_b')::uuid) = 'pagado', 'B no ve su cobro pagado';
  assert tst.count('select 1 from app.billing_payments') = 1, 'B ve pagos ajenos';
end $$;

-- 8. Cancelar: queda marcado y no lo hace otra persona.
reset role; select tst.act_as('a2000000-0000-0000-0000-000000000002'); set role authenticated;
select tst.must_fail($$select app.billing_set_cancel('aaaaaaaa-0000-0000-0000-00000000000a', true)$$, 'asesor cancela');
reset role; select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
select app.billing_set_cancel('aaaaaaaa-0000-0000-0000-00000000000a', true);
reset role;
do $$ begin
  assert (select cancel_at_period_end from app.org_billing where org_id = 'aaaaaaaa-0000-0000-0000-00000000000a'), 'No quedó la cancelación';
end $$;

\echo '✔ 97_cobro: OK'
