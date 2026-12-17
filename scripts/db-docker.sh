#!/usr/bin/env bash
# Postgres 16 DESCARTÁVEL em contêiner (dados sintéticos), para máquinas sem binários locais (ex.: Windows + Docker Desktop).
# Mesma interface do db-local.sh: up|down|reset|resetdb|status|env. Ativado por DB_MODE=docker (db-local.sh delega para cá).
# Paridade com Supabase: NÃO é Supabase (VER-013); sem pgmq/pgvector/pg_cron; esquema auth simulado em db/local/supabase_shim.sql.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NAME="${LASTRO_PG_CONTAINER:-lastro-pg}"
IMAGE="${LASTRO_PG_IMAGE:-postgres:16}"
PORT="${PGPORT:-54329}"
DB="${PGDATABASE:-plataforma_dev}"
psqlc() { docker exec -i "$NAME" psql -U postgres "$@"; }

ready() { for _ in $(seq 1 60); do docker exec "$NAME" pg_isready -U postgres -q 2>/dev/null && return 0; sleep 1; done; return 1; }

case "${1:-}" in
  up)
    if ! docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then
      docker run -d --name "$NAME" -p "127.0.0.1:$PORT:5432" -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_INITDB_ARGS="-E UTF8 --locale=C.UTF-8" "$IMAGE" >/dev/null
    elif ! docker ps --format '{{.Names}}' | grep -qx "$NAME"; then
      docker start "$NAME" >/dev/null
    fi
    ready || { echo "Postgres não ficou pronto" >&2; exit 1; }
    if ! psqlc -d postgres -Atc "select 1 from pg_database where datname='$DB'" | grep -q 1; then
      psqlc -d postgres -qc "create database $DB"
    fi
    psqlc -d "$DB" -v ON_ERROR_STOP=1 -q < "$ROOT/db/local/supabase_shim.sql"
    echo "ok: Postgres em contêiner $NAME, 127.0.0.1:$PORT, banco $DB"
    ;;
  down) docker stop "$NAME" >/dev/null 2>&1 || true; echo "parado" ;;
  reset) docker rm -f "$NAME" >/dev/null 2>&1 || true; "$0" up ;;
  resetdb)
    "$0" up
    psqlc -d postgres -q -c "drop database if exists $DB with (force)"
    "$0" up
    ;;
  status) docker ps --filter "name=^${NAME}$" --format '{{.Status}}' | head -1 ;;
  env) echo "export PGHOST=127.0.0.1 PGPORT=$PORT PGUSER=postgres PGDATABASE=$DB" ;;
  *) echo "uso: $0 up|down|reset|resetdb|status|env" >&2; exit 2 ;;
esac
