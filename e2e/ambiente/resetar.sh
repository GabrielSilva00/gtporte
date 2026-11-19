#!/usr/bin/env bash
# Recria o Supabase local do zero (banco vazio) e prepara as contas de teste.
set -euo pipefail
cd "$(dirname "$0")"
docker compose --env-file ambiente.env down -v --remove-orphans >/dev/null 2>&1 || true
rm -rf volumes/storage
docker compose --env-file ambiente.env up -d --wait
./preparar.sh
