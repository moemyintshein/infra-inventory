#!/usr/bin/env bash
# Backs up the Infra Inventory System PostgreSQL database and uploaded attachments.
#
# Usage: ./scripts/backup.sh [output-directory]
#
# Optional environment (see .env.example):
#   BACKUP_AGE_RECIPIENT       age public key; encrypts every backup artifact
#   BACKUP_REQUIRE_ENCRYPTION  fail when true and no recipient is configured
#   BACKUP_RCLONE_REMOTE       rclone target, e.g. remote:infravault-backups
#   BACKUP_KEEP_DAYS           local retention in days (default 14)
set -euo pipefail
umask 077

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -f .env ]; then
  echo "error: .env not found. Copy .env.example to .env first." >&2
  exit 1
fi

# Parse .env safely: values such as "Infra Inventory System" contain spaces,
# which a plain `source` would execute as a command.
load_env() {
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in ''|\#*) continue ;; esac
    case "$line" in *=*) ;; *) continue ;; esac
    key="${line%%=*}"
    value="${line#*=}"
    [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    export "$key=$value"
  done < .env
}
load_env

OUTPUT_DIR="${1:-$ROOT_DIR/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$OUTPUT_DIR"

DB_BASE="infravault-db-$STAMP.dump"
UPLOADS_BASE="infravault-uploads-$STAMP.tar.gz"
CHECKSUM_BASE="infravault-checksums-$STAMP.sha256"
DB_FILE="$OUTPUT_DIR/$DB_BASE"
UPLOADS_FILE="$OUTPUT_DIR/$UPLOADS_BASE"
CHECKSUM_FILE="$OUTPUT_DIR/$CHECKSUM_BASE"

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

echo "==> Writing checksums"
if [ -n "$UPLOADS_FILE" ]; then
  (cd "$OUTPUT_DIR" && sha256sum "$DB_BASE" "$UPLOADS_BASE" > "$CHECKSUM_BASE")
else
  (cd "$OUTPUT_DIR" && sha256sum "$DB_BASE" > "$CHECKSUM_BASE")
fi

if [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then
  if ! command -v age >/dev/null 2>&1; then
    echo "error: BACKUP_AGE_RECIPIENT is set but the 'age' binary is not installed" >&2
    exit 1
  fi

  echo "==> Encrypting backup artifacts for the configured age recipient"
  encrypt_file() {
    local file="$1"
    age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" --output "$file.age" "$file"
    rm -f "$file"
  }
  encrypt_file "$DB_FILE"
  DB_FILE="$DB_FILE.age"
  if [ -n "$UPLOADS_FILE" ]; then
    encrypt_file "$UPLOADS_FILE"
    UPLOADS_FILE="$UPLOADS_FILE.age"
  fi
elif [ "${BACKUP_REQUIRE_ENCRYPTION:-false}" = "true" ]; then
  echo "error: BACKUP_REQUIRE_ENCRYPTION=true but BACKUP_AGE_RECIPIENT is not configured" >&2
  exit 1
else
  echo "warning: backups are not encrypted. Set BACKUP_AGE_RECIPIENT to enable age encryption." >&2
fi

if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
  if ! command -v rclone >/dev/null 2>&1; then
    echo "error: BACKUP_RCLONE_REMOTE is set but rclone is not installed" >&2
    exit 1
  fi
  echo "==> Copying backups to $BACKUP_RCLONE_REMOTE"
  rclone copy "$OUTPUT_DIR" "$BACKUP_RCLONE_REMOTE" --include "infravault-*$STAMP*"
fi

echo "==> Pruning backups older than $KEEP_DAYS days"
find "$OUTPUT_DIR" -maxdepth 1 -name 'infravault-*' -type f -mtime "+$KEEP_DAYS" -print -delete || true

echo
echo "Backup complete:"
echo "  database : $DB_FILE ($(du -h "$DB_FILE" | cut -f1))"
if [ -n "$UPLOADS_FILE" ]; then
  echo "  uploads  : $UPLOADS_FILE ($(du -h "$UPLOADS_FILE" | cut -f1))"
fi
echo "  checksums: $CHECKSUM_FILE"
echo
echo "Verify with: ./scripts/backup-verify.sh \"$DB_FILE\""
