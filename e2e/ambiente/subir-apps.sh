#!/usr/bin/env bash
# Sobe o painel (5173), o app do estudante (5180) e o do motorista (5190)
# apontando para o Supabase local (gateway em 54321). Ctrl+C encerra tudo.
set -euo pipefail
cd "$(dirname "$0")"
set -a; source ./ambiente.env; set +a
export VITE_SUPABASE_URL=http://localhost:54321
export VITE_SUPABASE_ANON_KEY="$ANON_KEY"
export VITE_URL_APP_ESTUDANTE=http://localhost:5180
export VITE_URL_APP_MOTORISTA=http://localhost:5190
cd ../..
trap 'kill 0' EXIT
node e2e/ambiente/gateway.mjs &
npx vite --port 5173 --strictPort &
(cd estudante-app && npx vite --port 5180 --strictPort) &
(cd motorista-app && npx vite --port 5190 --strictPort) &
wait
