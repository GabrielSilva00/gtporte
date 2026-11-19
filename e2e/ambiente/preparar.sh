#!/usr/bin/env bash
# Aplica as migrations no Supabase local (docker compose em e2e/ambiente),
# cria as contas de teste e grava os dados mínimos. Idempotente.
set -euo pipefail
cd "$(dirname "$0")"
set -a; source ./ambiente.env; set +a
RAIZ=../..
export PGPASSWORD="$PW"
PSQL="psql -h localhost -p 54322 -U postgres -d postgres -v ON_ERROR_STOP=1 -q"

export PGOPTIONS='-c client_min_messages=warning'

# GoTrue e Storage criam as tabelas deles ao subir; as migrations dependem delas
for i in $(seq 1 60); do
  pronto=$($PSQL -Atc "select to_regclass('auth.users') is not null and to_regclass('storage.buckets') is not null" 2>/dev/null || true)
  [ "$pronto" = "t" ] && break
  sleep 2
done
# As migrations rodam uma vez, num banco recém-criado
if [ "$($PSQL -Atc "select to_regclass('public.perfil') is null")" = "t" ]; then
  for f in $(ls "$RAIZ"/supabase/migrations/*.sql | sort); do $PSQL -f "$f" >/dev/null; done
  echo "migrations aplicadas"
fi

criar_conta() {  # email senha nome
  curl -s -o /dev/null -X POST "http://localhost:9999/admin/users" \
    -H "apikey: $SERVICE_ROLE_KEY" -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
    -H 'content-type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"$2\",\"email_confirm\":true,\"user_metadata\":{\"nome\":\"$3\"}}"
}
criar_conta secretaria@gtporte.local secretaria123 "Secretaria de Transporte"
criar_conta joao.pereira@gtporte.local motorista123 "João Pereira"
$PSQL -f seed.sql
$PSQL -c "notify pgrst, 'reload schema'"
echo "contas de teste prontas"
