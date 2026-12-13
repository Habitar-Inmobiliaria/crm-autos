-- Importador de catálogo: idempotente, solo service_role, valida el archivo.
\set QUIET on
set client_min_messages = warning;

select tst.act_as('a1000000-0000-0000-0000-000000000001'); set role authenticated;
select tst.must_fail($$select * from app.import_catalog_versions('[]', 'x', 'x')$$, 'usuario importa catálogo');

reset role; set role service_role;
create temp table r as select * from app.import_catalog_versions($j$[
 {"marca":"Mazda","linea":"CX-5","version":"Grand Touring 2.5 AT 4x4","anio_desde":"2018","anio_hasta":"2022","codigo":"T-0001","cilindraje":"2488","combustible":"Gasolina","transmision":"Automática","traccion":"4x4"},
 {"marca":"Mazda","linea":"CX-5","version":"Touring 2.0 AT","anio_desde":"2018","codigo":"T-0002"},
 {"marca":"BYD","linea":"Dolphin","version":"Mini EV","anio_desde":"2024","codigo":"T-0003","combustible":"Eléctrico"}
]$j$, 'prueba', 'v1');
do $$ begin
  assert (select makes_new from r) = 1 and (select lines_new from r) = 1 and (select versions_new from r) = 3, 'Conteos de importación';
end $$;
-- Segunda corrida con un cambio de nombre: actualiza, no duplica.
create temp table r2 as select * from app.import_catalog_versions($j$[
 {"marca":"Mazda","linea":"CX-5","version":"Touring 2.0 AT (6 vel.)","anio_desde":"2018","codigo":"T-0002"}
]$j$, 'prueba', 'v2');
do $$ begin
  assert (select versions_new from r2) = 0 and (select versions_updated from r2) = 1, 'La re-importación duplicó';
  assert (select name from app.catalog_versions where fasecolda_code = 'T-0002') = 'Touring 2.0 AT (6 vel.)', 'No actualizó';
end $$;
select tst.must_fail($$select * from app.import_catalog_versions('[{"marca":"X","linea":"Y","version":"Z"}]', 'p', 'v')$$, 'fila sin código');
select tst.must_fail($$select * from app.import_catalog_versions('[{"marca":"X","linea":"Y","version":"Z","codigo":"D"},{"marca":"X","linea":"Y","version":"W","codigo":"D"}]', 'p', 'v')$$, 'códigos repetidos');
reset role;
\echo '✔ 40_catalogo: OK'
