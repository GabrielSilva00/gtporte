#!/usr/bin/env bash
# Zera o Supabase local, roda os 3 testes E2E e monta o vídeo.
# Os apps precisam estar no ar: ambiente/subir-apps.sh (em outro terminal).
set -uo pipefail
cd "$(dirname "$0")"
./ambiente/resetar.sh
rm -rf resultados
npx playwright test "$@"
status=$?
node montar-video.mjs || true
exit $status
