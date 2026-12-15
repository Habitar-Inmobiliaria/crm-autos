-- =====================================================================
-- Exportación contable de comisiones de co-venta (CSV / Excel).
--
-- La plataforma NO factura: entrega al aliado los datos para que él (o su
-- contador) facture en su propio software. Por eso:
--   * Solo owner/admin con MFA pueden exportar (incluye la identificación
--     de la contraparte, que es dato personal si es persona natural).
--   * Solo co-ventas cerradas o con comisión pagada, donde la org es parte.
--   * Cada exportación queda en audit_log (trazabilidad, Ley 1581).
--
-- Reparto: comisión total = fija, o % sobre el precio final de venta.
-- split_listing_pct es la parte del aliado que tiene el carro; el resto es
-- del aliado que trajo al comprador. Supuesto: quien tiene el carro recibe
-- el dinero de la venta, así que el aliado que trajo al comprador le factura
-- su parte. Confirmar con el contrato de red de aliados.
-- =====================================================================

create or replace function app.export_co_sale_commissions(p_org uuid, p_from date, p_to date)
returns table (
  codigo text,
  fecha_cierre date,
  estado text,
  mi_rol text,
  contraparte_nombre text,
  contraparte_tipo_doc text,
  contraparte_documento text,
  contraparte_correo text,
  contraparte_ciudad text,
  placa text,
  precio_final_cop bigint,
  base_comision text,
  comision_total_cop bigint,
  valor_para_mi_cop bigint,
  valor_para_contraparte_cop bigint,
  facturacion text
)
language plpgsql volatile security definer
set search_path = app, extensions, public, pg_temp as $$
declare n int;
begin
  if p_org is null or p_org not in (select app.my_admin_org_ids()) then
    raise exception 'Solo el dueño o un administrador con MFA puede exportar' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Rango de fechas inválido (máximo un año)' using errcode = '22023';
  end if;

  return query
  with s as (
    select cs.*,
           coalesce(cs.commission_fixed_cop,
                    round(coalesce(cs.final_price_cop, 0) * cs.commission_pct / 100)::bigint) as total,
           (cs.listing_org_id = p_org) as soy_listing
      from app.co_sales cs
     where p_org in (cs.listing_org_id, cs.buyer_org_id)
       and cs.status in ('cerrada', 'comision_pagada')
       and cs.closed_at is not null
       and (cs.closed_at at time zone 'America/Bogota')::date between p_from and p_to
  ), r as (
    select s.*,
           round(s.total * s.split_listing_pct / 100)::bigint as parte_listing
      from s
  )
  select r.public_code,
         (r.closed_at at time zone 'America/Bogota')::date,
         case r.status when 'cerrada' then 'Cerrada' else 'Comisión pagada' end,
         case when r.soy_listing then 'Tenía el vehículo' else 'Trajo al comprador' end,
         coalesce(oi.legal_name, o.display_name),
         oi.doc_type::text,
         oi.doc_number,
         oi.email::text,
         oi.city_code,
         v.plate,
         r.final_price_cop,
         case when r.commission_fixed_cop is not null then 'Valor fijo'
              else trim(to_char(r.commission_pct, 'FM990.00')) || '% del precio final' end,
         r.total,
         case when r.soy_listing then r.parte_listing else r.total - r.parte_listing end,
         case when r.soy_listing then r.total - r.parte_listing else r.parte_listing end,
         case when r.soy_listing then 'La contraparte le factura a usted su parte'
              else 'Usted le factura a la contraparte su parte' end
    from r
    join app.organizations o on o.id = case when r.soy_listing then r.buyer_org_id else r.listing_org_id end
    left join app.org_identity oi on oi.org_id = o.id
    join app.vehicles v on v.id = r.vehicle_id
   order by r.closed_at, r.public_code;

  get diagnostics n = row_count;
  insert into app.audit_log (user_id, org_id, table_name, row_id, action, new_data)
  values (app.current_user_id(), p_org, 'exportacion_contable', null, 'EXPORT',
          jsonb_build_object('tipo', 'comisiones_co_venta', 'desde', p_from, 'hasta', p_to, 'filas', n));
end $$;

revoke all on function app.export_co_sale_commissions(uuid, date, date) from public, anon;
grant execute on function app.export_co_sale_commissions(uuid, date, date) to authenticated;
