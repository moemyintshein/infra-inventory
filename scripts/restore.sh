#!/usr/bin/env bash
# Restores an Infra Inventory System database (and optionally uploads) from a backup.
#
# Usage: ./scripts/restore.sh <database.dump> [uploads.tar.gz]
#        FORCE=1 ./scripts/restore.sh <database.dump> [uploads.tar.gz]
#
# WARNING: restoring replaces the current database contents.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ "$#" -lt 1 ]; then
  echo "usage: $0 <database.dump> [uploads.tar.gz]" >&2
  exit 1
fi

DB_FILE="$1"
UPLOADS_FILE="${2:-}"

if [ ! -f "$DB_FILE" ]; then
  echo "error: backup file '$DB_FILE' not found" >&2
  exit 1
fi
if [ -n "$UPLOADS_FILE" ] && [ ! -f "$UPLOADS_FILE" ]; then
  echo "error: uploads archive '$UPLOADS_FILE' not found" >&2
  exit 1
fi
if [ ! -f .env ]; then
  echo "error: .env not found" >&2
  exit 1
fi

# shellcheck disable=SC1091
set -a; . ./.env; set +a

if [ "${FORCE:-0}" != "1" ]; then
  echo "This will REPLACE the contents of database '$POSTGRES_DB'."
  read -r -p "Type 'restore' to continue: " confirmation
  if [ "$confirmation" != "restore" ]; then
    echo "Aborted."
    exit 1
  fi
fi

echo "==> Checking PostgreSQL availability"
for _ in $(seq 1 30); do
  if docker compose exec -T postgres pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

echo "==> Stopping application containers (database stays up)"
docker compose stop nginx backend worker frontend >/dev/null 2>&1 || true

echo "==> Restoring database"
docker compose exec -T postgres pg_restore \
  -U "$POSTGRES_USER" \
  -d "$POSTGRES_DB" \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  --single-transaction < "$DB_FILE"

if [ -n "$UPLOADS_FILE" ]; then
  echo "==> Restoring uploaded attachments"
  docker compose up -d backend >/dev/null
  for _ in $(seq 1 30); do
    if docker compose exec -T backend test -d /app/uploads 2>/dev/null; then
      break
    fi
    sleep 1
  done
  docker compose exec -T backend sh -c 'rm -rf /app/uploads/*' || true
  docker compose exec -T backend tar xzf - -C /app/uploads < "$UPLOADS_FILE"
fi

echo "==> Starting the stack"
docker compose up -d

echo
echo "Restore complete. Verify with: curl -fsS http://localhost:${HTTP_PORT:-8080}/healthz"
