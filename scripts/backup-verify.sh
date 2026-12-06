#!/usr/bin/env bash
# Verifies the latest (or a specified) backup by restoring it into a scratch
# database, validating checksums and checking the uploads archive.
#
# Usage: ./scripts/backup-verify.sh [database.dump[.age]] [backup-directory]
#
# Encrypted backups require BACKUP_AGE_IDENTITY to point at the age private key.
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

OUTPUT_DIR="${2:-$ROOT_DIR/backups}"
DB_FILE="${1:-}"

if [ -z "$DB_FILE" ]; then
  DB_FILE="$(find "$OUTPUT_DIR" -maxdepth 1 -type f -name 'infravault-db-*.dump*' -printf '%T@ %p\n' 2>/dev/null \
    | sort -nr | head -1 | cut -d' ' -f2- || true)"
fi
if [ -z "$DB_FILE" ] || [ ! -f "$DB_FILE" ]; then
  echo "error: no database backup found in $OUTPUT_DIR" >&2
  exit 1
fi

DB_BASENAME="$(basename "$DB_FILE")"
STAMP="$(printf '%s' "$DB_BASENAME" | sed -E 's/^infravault-db-(.+)\.dump(\.age)?$/\1/')"
CHECKSUM_FILE="$(dirname "$DB_FILE")/infravault-checksums-$STAMP.sha256"

UPLOADS_FILE=""
for candidate in \
  "$(dirname "$DB_FILE")/infravault-uploads-$STAMP.tar.gz" \
  "$(dirname "$DB_FILE")/infravault-uploads-$STAMP.tar.gz.age"; do
  if [ -f "$candidate" ]; then
    UPLOADS_FILE="$candidate"
    break
  fi
done

TMP_DIR="$(mktemp -d)"
SCRATCH_DB="infravault_verify_$(printf '%s' "$STAMP" | tr -cd 'A-Za-z0-9_')"

cleanup() {
  docker compose exec -T postgres psql -U "$POSTGRES_USER" -d postgres \
    -c "DROP DATABASE IF EXISTS \"$SCRATCH_DB\" WITH (FORCE);" >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT INT TERM

require_age() {
  if [ -z "${BACKUP_AGE_IDENTITY:-}" ] || [ ! -f "$BACKUP_AGE_IDENTITY" ]; then
    echo "error: encrypted backup requires BACKUP_AGE_IDENTITY pointing at the age private key" >&2
    exit 1
  fi
  command -v age >/dev/null 2>&1 || {
    echo "error: 'age' is required to decrypt this backup" >&2
    exit 1
  }
}

DB_PLAIN="$DB_FILE"
if [[ "$DB_FILE" == *.age ]]; then
  require_age
  DB_PLAIN="$TMP_DIR/${DB_BASENAME%.age}"
  echo "==> Decrypting database backup"
  age --decrypt --identity "$BACKUP_AGE_IDENTITY" --output "$DB_PLAIN" "$DB_FILE"
fi

UPLOADS_PLAIN=""
if [ -n "$UPLOADS_FILE" ]; then
  UPLOADS_PLAIN="$UPLOADS_FILE"
  if [[ "$UPLOADS_FILE" == *.age ]]; then
    require_age
    UPLOADS_PLAIN="$TMP_DIR/$(basename "${UPLOADS_FILE%.age}")"
    echo "==> Decrypting uploads backup"
    age --decrypt --identity "$BACKUP_AGE_IDENTITY" --output "$UPLOADS_PLAIN" "$UPLOADS_FILE"
  fi
fi

echo "==> Verifying checksums"
if [ -f "$CHECKSUM_FILE" ]; then
  if [ "$DB_PLAIN" = "$DB_FILE" ]; then
    (cd "$(dirname "$DB_FILE")" && grep -F "  $(basename "$DB_FILE")" "$CHECKSUM_FILE" | sha256sum -c -)
  else
    (cd "$TMP_DIR" && grep -F "  $(basename "$DB_PLAIN")" "$CHECKSUM_FILE" | sha256sum -c -)
  fi
  if [ -n "$UPLOADS_PLAIN" ]; then
    if [ "$UPLOADS_PLAIN" = "$UPLOADS_FILE" ]; then
      (cd "$(dirname "$UPLOADS_FILE")" && grep -F "  $(basename "$UPLOADS_FILE")" "$CHECKSUM_FILE" | sha256sum -c -)
    else
      (cd "$TMP_DIR" && grep -F "  $(basename "$UPLOADS_PLAIN")" "$CHECKSUM_FILE" | sha256sum -c -)
    fi
  fi
else
  echo "warning: checksum file '$CHECKSUM_FILE' not found" >&2
fi

if [ -n "$UPLOADS_PLAIN" ]; then
  echo "==> Listing uploads archive"
  tar tzf "$UPLOADS_PLAIN" >/dev/null
  echo "    uploads archive is readable ($(du -h "$UPLOADS_PLAIN" | cut -f1))"
else
  echo "warning: no uploads archive found for this backup" >&2
fi

echo "==> Recreating scratch database '$SCRATCH_DB'"
docker compose exec -T postgres psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS \"$SCRATCH_DB\" WITH (FORCE);" \
  -c "CREATE DATABASE \"$SCRATCH_DB\";" >/dev/null

echo "==> Restoring database into scratch database"
docker compose exec -T postgres pg_restore \
  -U "$POSTGRES_USER" \
  -d "$SCRATCH_DB" \
  --no-owner \
  --no-privileges \
  --single-transaction < "$DB_PLAIN"

echo "==> Checking restored contents"
MIGRATIONS="$(docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$SCRATCH_DB" -tAc 'SELECT count(*) FROM _prisma_migrations;')"
USERS="$(docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$SCRATCH_DB" -tAc 'SELECT count(*) FROM users;')"
ASSETS="$(docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$SCRATCH_DB" -tAc 'SELECT count(*) FROM assets;')"

echo "    migrations: $MIGRATIONS"
echo "    users     : $USERS"
echo "    assets    : $ASSETS"

if [ "$MIGRATIONS" -lt 1 ]; then
  echo "error: restored database has no applied migrations" >&2
  exit 1
fi

echo
echo "Backup verification succeeded: $DB_FILE"
