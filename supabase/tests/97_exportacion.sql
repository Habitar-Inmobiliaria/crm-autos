-- =====================================================================
-- Exportación contable de comisiones de co-venta.
-- A tiene el carro, B trajo al comprador. C es ajeno.
-- =====================================================================
\set QUIET on
set client_min_messages = warning;

insert into app.co_sales (id, public_code, network_id, vehicle_id, listing_org_id, buyer_org_id, buyer_ref,
                          commission_pct, split_listing_pct, accrual_event, contract_document_id,
                          status, final_price_cop, closed_at)
select '7e000000-0000-0000-0000-000000000001', 'CV-2026-9001', n.id, '0a000000-0000-0000-0000-0000000000a1',
       'aaaaaaaa-0000-0000-0000-00000000000a', 'bbbbbbbb-0000-0000-0000-00000000000b', 'ref-1',
       3.00, 40, 'traspaso_registrado', (select id from app.legal_documents where kind = 'contrato_red_aliados' limit 1),
       'cerrada', 50000000, '2026-12-10 15:00-05'
  from app.networks n limit 1;
-- Una co-venta aún abierta no debe salir.
insert into app.co_sales (id, public_code, network_id, vehicle_id, listing_org_id, buyer_org_id, buyer_ref,
                          commission_fixed_cop, split_listing_pct, accrual_event, contract_document_id, status)
select '7e000000-0000-0000-0000-000000000002', 'CV-2026-9002', n.id, '0a000000-0000-0000-0000-0000000000a1',
       'aaaaaaaa-0000-0000-0000-00000000000a', 'bbbbbbbb-0000-0000-0000-00000000000b', 'ref-2',
       1000000, 50, 'traspaso_registrado', (select id from app.legal_documents where kind = 'contrato_red_aliados' limit 1),
       'aceptada'
  from app.networks n limit 1;

-- Dueño de B (trajo al comprador): 3% de 50 M = 1.500.000; A se queda 40% = 600.000; B 900.000.
select tst.act_as('b1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$
declare r record;
begin
  assert tst.count($q$select 1 from app.export_co_sale_commissions('bbbbbbbb-0000-0000-0000-00000000000b', '2026-12-01', '2026-12-31')$q$) = 1,
    'B debe ver solo la co-venta cerrada';
  select * into r from app.export_co_sale_commissions('bbbbbbbb-0000-0000-0000-00000000000b', '2026-12-01', '2026-12-31');
  assert r.comision_total_cop = 1500000, 'Comisión total';
  assert r.valor_para_mi_cop = 900000 and r.valor_para_contraparte_cop = 600000, 'Reparto para B';
  assert r.contraparte_documento = '9000000011' and r.contraparte_nombre = 'Autos A SAS', 'Identidad de la contraparte';
  assert r.fecha_cierre = '2026-12-10', 'Fecha de cierre en hora de Colombia';
  assert tst.count($q$select 1 from app.export_co_sale_commissions('bbbbbbbb-0000-0000-0000-00000000000b', '2026-11-01', '2026-11-30')$q$) = 0,
    'Fuera de rango';
end $$;
select tst.must_fail($q$select * from app.export_co_sale_commissions('aaaaaaaa-0000-0000-0000-00000000000a', '2026-12-01', '2026-12-31')$q$, 'B exporta por A');
select tst.must_fail($q$select * from app.export_co_sale_commissions('bbbbbbbb-0000-0000-0000-00000000000b', '2026-12-31', '2026-12-01')$q$, 'rango invertido');
select tst.must_fail($q$select * from app.export_co_sale_commissions('bbbbbbbb-0000-0000-0000-00000000000b', '2024-01-01', '2026-12-31')$q$, 'rango de más de un año');

-- Sin MFA (aal1) el dueño no puede exportar.
reset role; select tst.act_as('b1000000-0000-0000-0000-000000000001', 'aal1'); set role authenticated;
select tst.must_fail($q$select * from app.export_co_sale_commissions('bbbbbbbb-0000-0000-0000-00000000000b', '2026-12-01', '2026-12-31')$q$, 'exportar sin MFA');

-- Dueño de A (tenía el carro).
reset role; select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
do $$
declare r record;
begin
  select * into r from app.export_co_sale_commissions('aaaaaaaa-0000-0000-0000-00000000000a', '2026-12-01', '2026-12-31');
  assert r.valor_para_mi_cop = 600000 and r.valor_para_contraparte_cop = 900000, 'Reparto para A';
  assert r.contraparte_tipo_doc = 'CC' and r.mi_rol = 'Tenía el vehículo', 'Rol y contraparte de A';
end $$;

-- El asesor de A no exporta; C (ajeno) tampoco; anon menos.
reset role; select tst.act_as('a2000000-0000-0000-0000-000000000002'); set role authenticated;
select tst.must_fail($q$select * from app.export_co_sale_commissions('aaaaaaaa-0000-0000-0000-00000000000a', '2026-12-01', '2026-12-31')$q$, 'asesor exporta');
reset role; select tst.act_as('c1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($q$select * from app.export_co_sale_commissions('aaaaaaaa-0000-0000-0000-00000000000a', '2026-12-01', '2026-12-31')$q$, 'C exporta por A');
reset role; select tst.act_as(null); set role anon;
select tst.must_fail($q$select * from app.export_co_sale_commissions('aaaaaaaa-0000-0000-0000-00000000000a', '2026-12-01', '2026-12-31')$q$, 'anon exporta');
reset role;

-- Cada exportación exitosa queda en la bitácora (B una vez en dic + una vacía en nov, A una).
do $$ begin
  assert (select count(*) from app.audit_log where table_name = 'exportacion_contable') = 4, 'Bitácora de exportaciones';
end $$;

\echo '✔ 97_exportacion: OK'
