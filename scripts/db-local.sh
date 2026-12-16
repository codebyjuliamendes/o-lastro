#!/usr/bin/env bash
# Postgres local descartável (dados sintéticos). Uso: scripts/db-local.sh up|down|reset|resetdb|status|env
# Pré-requisito: postgresql-16 (binários em /usr/lib/postgresql/16/bin). Sem senha: socket Unix local, auth trust.
# Paridade com Supabase: NÃO é Supabase (VER-013); sem pgmq/pgvector/pg_cron; esquema auth simulado em db/local/supabase_shim.sql.
set -euo pipefail
# DB_MODE=docker: Postgres em contêiner (sem binários locais). Mesma interface.
if [ "${DB_MODE:-}" = "docker" ]; then exec "$(dirname "${BASH_SOURCE[0]}")/db-docker.sh" "$@"; fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
DATA="$ROOT/.local/pgdata"
SOCK="$ROOT/.local/pgsock"
PORT="${PGPORT:-54329}"
DB="${PGDATABASE:-plataforma_dev}"
# Postgres não roda como root: usa o usuário do SO "postgres" quando executado como root.
run() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }

prepare_dirs() {
  mkdir -p "$ROOT/.local" "$SOCK"
  if [ "$(id -u)" = 0 ]; then
    chown postgres:postgres "$SOCK"
    # postgres precisa atravessar os diretórios pai
    chmod o+x "$(dirname "$ROOT")" "$ROOT" "$ROOT/.local"
    [ -d "$DATA" ] && chown -R postgres:postgres "$DATA" || true
  fi
}

case "${1:-}" in
  up)
    prepare_dirs
    if [ ! -d "$DATA" ]; then
      mkdir -p "$DATA"; [ "$(id -u)" = 0 ] && chown postgres:postgres "$DATA"
      run "$PGBIN/initdb" -D "$DATA" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null
    fi
    if ! run "$PGBIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
      run "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT -k $SOCK -c listen_addresses=''" -l "$SOCK/pg.log" -w start >/dev/null
    fi
    if ! run psql -h "$SOCK" -p "$PORT" -U postgres -d postgres -Atc "select 1 from pg_database where datname='$DB'" | grep -q 1; then
      run "$PGBIN/createdb" -h "$SOCK" -p "$PORT" -U postgres "$DB"
    fi
    run psql -h "$SOCK" -p "$PORT" -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q -f "$ROOT/db/local/supabase_shim.sql"
    echo "ok: Postgres em socket $SOCK porta $PORT banco $DB"
    ;;
  down)
    run "$PGBIN/pg_ctl" -D "$DATA" -m fast stop >/dev/null 2>&1 || true
    echo "parado"
    ;;
  reset)
    "$0" down
    rm -rf "$DATA"
    "$0" up
    ;;
  resetdb)   # recria só o banco (rápido): do zero, sem logins nem migrações
    "$0" up
    run psql -h "$SOCK" -p "$PORT" -U postgres -d postgres -q -c "drop database if exists $DB with (force)"
    "$0" up
    ;;
  status)
    run "$PGBIN/pg_ctl" -D "$DATA" status | head -1
    ;;
  env)
    echo "export PGHOST=$SOCK PGPORT=$PORT PGUSER=postgres PGDATABASE=$DB"
    ;;
  *) echo "uso: $0 up|down|reset|resetdb|status|env" >&2; exit 2;;
esac
