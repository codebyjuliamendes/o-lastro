#!/usr/bin/env bash
# Sobe o backend LOCAL para o front conversar com ele (dados 100% sintéticos).
#   scripts/dev-api.sh        -> Postgres (docker) + migrações + seed sintético + API em :3000 (primeiro plano)
#   scripts/dev-api.sh down   -> para o contêiner do Postgres
#   scripts/dev-api.sh token  -> imprime um JWT de dev (1h) para curl
# Chaves/segredos gerados em .dev/ (no .gitignore). Contêiner próprio (lastro-dev-api-pg) na porta 54334.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
export LASTRO_PG_CONTAINER="${LASTRO_PG_CONTAINER:-lastro-dev-api-pg}"
export PGPORT="${PGPORT:-54334}"
export PGDATABASE="${PGDATABASE:-lastro_dev}"
DEV_DIR=".dev" # relativo: node no Windows não entende /c/...

case "${1:-up}" in
  down) scripts/db-docker.sh down; exit 0 ;;
  token) node dist/tools/dev-token.js token "$DEV_DIR"; exit 0 ;;
  up) ;;
  *) echo "uso: $0 [up|down|token]" >&2; exit 2 ;;
esac

[ -d node_modules ] || npm ci --no-audit --no-fund
scripts/db-docker.sh up
eval "$(scripts/db-docker.sh env)"
export NODE_ENV=development
npm run build --silent
node dist/tools/migrate.js
node dist/tools/dev-token.js keys "$DEV_DIR"
node dist/tools/dev-seed.js "$DEV_DIR/seed.json"

# shellcheck disable=SC1091
. "$DEV_DIR/secrets.env"
AUTH_JWKS_JSON="$(cat "$DEV_DIR/jwks.json")"
export AUTH_JWKS_JSON STORAGE_DRIVER=double PORT="${PORT:-3000}"
export PGUSER="$(node -p "require(require('path').resolve('$DEV_DIR/seed.json')).apiLogin")"
echo "API em http://localhost:$PORT (login $PGUSER, banco $PGDATABASE em 127.0.0.1:$PGPORT). Ctrl+C para parar."
exec node dist/src/main.js
