#!/usr/bin/env bash
# Aplica as migrações num Postgres comum (sem Docker) e roda as verificações de segurança.
# Uso: DATABASE_URL=postgres://user@localhost/postgres bash supabase/tests/plain-postgres/run.sh
# Cria e apaga um banco temporário "golaco_test".
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$here/../.."
admin_url="${DATABASE_URL:-postgres://postgres@localhost:5432/postgres}"
test_url="${admin_url%/*}/golaco_test"

psql "$admin_url" -q -c 'drop database if exists golaco_test' -c 'create database golaco_test'
for role in anon authenticated service_role supabase_auth_admin; do
  psql "$admin_url" -q -tc "select 1 from pg_roles where rolname = '$role'" | grep -q 1 \
    || psql "$admin_url" -q -c "create role $role nologin"
done
psql "$test_url" -q -v ON_ERROR_STOP=1 -f "$here/00_supabase_shim.sql"
for f in "$root"/migrations/*.sql; do
  echo "migração: $(basename "$f")"
  psql "$test_url" -q -v ON_ERROR_STOP=1 -f "$f"
done
psql "$test_url" -q -v ON_ERROR_STOP=1 -o /dev/null -f "$here/99_security_checks.sql"
psql "$admin_url" -q -c 'drop database golaco_test'
echo "Tudo certo."
