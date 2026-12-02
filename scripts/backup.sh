#!/usr/bin/env bash
# Backs up the Infra Inventory System PostgreSQL database and uploaded attachments.
# Usage: ./scripts/backup.sh [output-directory]
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -f .env ]; then
  echo "error: .env not found. Copy .env.example to .env first." >&2
  exit 1
fi

# shellcheck disable=SC1091
set -a; . ./.env; set +a

OUTPUT_DIR="${1:-$ROOT_DIR/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$OUTPUT_DIR"

DB_FILE="$OUTPUT_DIR/infravault-db-$STAMP.dump"
UPLOADS_FILE="$OUTPUT_DIR/infravault-uploads-$STAMP.tar.gz"

echo "==> Backing up database '$POSTGRES_DB'"
docker compose exec -T postgres pg_dump \
  -U "$POSTGRES_USER" \
  -d "$POSTGRES_DB" \
  --format=custom \
  --no-owner \
  --no-privileges > "$DB_FILE"

if [ ! -s "$DB_FILE" ]; then
  echo "error: database dump is empty" >&2
  rm -f "$DB_FILE"
  exit 1
fi

echo "==> Backing up uploaded attachments"
if docker compose exec -T backend test -d /app/uploads 2>/dev/null; then
  docker compose exec -T backend tar czf - -C /app/uploads . > "$UPLOADS_FILE"
else
  echo "warning: uploads volume not available; skipping attachments" >&2
  UPLOADS_FILE=""
fi

echo "==> Pruning backups older than $KEEP_DAYS days"
find "$OUTPUT_DIR" -maxdepth 1 -name 'infravault-*' -type f -mtime "+$KEEP_DAYS" -print -delete || true

echo
echo "Backup complete:"
echo "  database : $DB_FILE ($(du -h "$DB_FILE" | cut -f1))"
if [ -n "$UPLOADS_FILE" ]; then
  echo "  uploads  : $UPLOADS_FILE ($(du -h "$UPLOADS_FILE" | cut -f1))"
fi
echo
echo "Restore with: ./scripts/restore.sh \"$DB_FILE\" ${UPLOADS_FILE:+\"$UPLOADS_FILE\"}"
