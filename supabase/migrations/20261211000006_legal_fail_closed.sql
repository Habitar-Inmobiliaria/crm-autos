-- =====================================================================
-- Arranque en producción: la aceptación legal falla cerrada.
--
-- 1. Antes, si no había documento vigente de un tipo exigido (por ejemplo,
--    producción sin textos cargados), pending_legal_documents devolvía 0 filas
--    y el panel dejaba pasar sin aceptar nada. Ahora missing_legal_kinds dice
--    qué tipos faltan y la app bloquea el panel hasta que estén cargados.
-- 2. Los documentos legales son inmutables: una aceptación es prueba de qué
--    texto se aceptó, así que no se puede editar ni borrar un documento.
--    Un cambio se publica como versión nueva.
-- =====================================================================

create or replace function app.missing_legal_kinds(p_org uuid)
returns app.legal_doc_kind[]
language sql stable security definer set search_path = app, extensions, public, pg_temp as $$
  select coalesce(array_agg(k order by k), '{}')
    from app.memberships m
    cross join lateral unnest(app.required_legal_kinds(m.role)) k
   where m.org_id = p_org and m.user_id = app.current_user_id()
     and not exists (select 1 from app.current_legal_documents c where c.kind = k)
$$;
revoke all on function app.missing_legal_kinds(uuid) from public, anon;
grant execute on function app.missing_legal_kinds(uuid) to authenticated;

drop trigger if exists legal_documents_ro on app.legal_documents;
create trigger legal_documents_ro before update or delete on app.legal_documents
  for each row execute function app.trg_block_mutation();
