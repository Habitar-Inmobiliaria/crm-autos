#!/usr/bin/env bash
# Crea una base limpia, aplica el stub de Supabase, las migraciones y la semilla,
# y corre las pruebas de aislamiento. Falla (exit != 0) si alguna prueba falla.
# Uso: PGHOST=localhost PGPORT=5432 PGUSER=postgres ./scripts/db-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${TEST_DB:-crm_autos_test}"
psql -v ON_ERROR_STOP=1 -q -d postgres -c "drop database if exists $DB" -c "create database $DB"
run() { psql -v ON_ERROR_STOP=1 -q -X -o /dev/null -d "$DB" -f "$1"; }
run supabase/tests/00_supabase_stub.sql
for f in supabase/migrations/*.sql; do echo "→ $f"; run "$f"; done
run supabase/seed.sql
for f in supabase/tests/[1-9]*.sql; do echo "▶ $f"; run "$f"; done
echo "✔ Todas las pruebas de base de datos pasaron"
