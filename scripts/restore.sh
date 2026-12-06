#!/usr/bin/env bash
# Restores an Infra Inventory System database (and optionally uploads) from a backup.
#
# Usage: ./scripts/restore.sh <database.dump[.age]> [uploads.tar.gz[.age]]
#        FORCE=1 ./scripts/restore.sh <database.dump[.age]> [uploads.tar.gz[.age]]
#
# Encrypted backups require BACKUP_AGE_IDENTITY to point at the age private key.
# WARNING: restoring replaces the current database contents.
set -euo pipefail
umask 077

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ "$#" -lt 1 ]; then
  echo "usage: $0 <database.dump[.age]> [uploads.tar.gz[.age]]" >&2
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

DB_BASENAME="$(basename "$DB_FILE")"
STAMP="$(printf '%s' "$DB_BASENAME" | sed -E 's/^infravault-db-(.+)\.dump(\.age)?$/\1/')"
CHECKSUM_FILE="$(dirname "$DB_FILE")/infravault-checksums-$STAMP.sha256"

TMP_DIR=""
cleanup() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
}
trap cleanup EXIT

require_age_identity() {
  if [ -z "${BACKUP_AGE_IDENTITY:-}" ] || [ ! -f "$BACKUP_AGE_IDENTITY" ]; then
    echo "error: encrypted backup requires BACKUP_AGE_IDENTITY pointing at the age private key" >&2
    exit 1
  fi
  command -v age >/dev/null 2>&1 || {
    echo "error: 'age' is required to decrypt this backup" >&2
    exit 1
  }
}

prepare_artifact() {
  local source="$1"
  if [[ "$source" == *.age ]]; then
    local plain
    plain="$TMP_DIR/$(basename "${source%.age}")"
    age --decrypt --identity "$BACKUP_AGE_IDENTITY" --output "$plain" "$source"
    printf '%s' "$plain"
  else
    printf '%s' "$source"
  fi
}

if [[ "$DB_FILE" == *.age || "$UPLOADS_FILE" == *.age ]]; then
  require_age_identity
  TMP_DIR="$(mktemp -d)"
fi

verify_checksum() {
  local plain="$1"
  local name
  name="$(basename "$plain")"

  if [ ! -f "$CHECKSUM_FILE" ]; then
    echo "warning: checksum file '$CHECKSUM_FILE' not found; skipping verification" >&2
    return
  fi
  if ! grep -Fq "  $name" "$CHECKSUM_FILE"; then
    echo "warning: no checksum recorded for $name; skipping verification" >&2
    return
  fi

  if [ -n "$TMP_DIR" ] && [ "$(dirname "$plain")" = "$TMP_DIR" ]; then
    (cd "$TMP_DIR" && grep -F "  $name" "$CHECKSUM_FILE" | sha256sum -c -)
  else
    (cd "$(dirname "$plain")" && grep -F "  $name" "$CHECKSUM_FILE" | sha256sum -c -)
  fi
}

DB_PLAIN="$(prepare_artifact "$DB_FILE")"
verify_checksum "$DB_PLAIN"

UPLOADS_PLAIN=""
if [ -n "$UPLOADS_FILE" ]; then
  UPLOADS_PLAIN="$(prepare_artifact "$UPLOADS_FILE")"
  verify_checksum "$UPLOADS_PLAIN"
  echo "==> Checking uploads archive"
  tar tzf "$UPLOADS_PLAIN" >/dev/null
fi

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
  --single-transaction < "$DB_PLAIN"

if [ -n "$UPLOADS_PLAIN" ]; then
  echo "==> Restoring uploaded attachments"
  docker compose up -d backend >/dev/null
  for _ in $(seq 1 30); do
    if docker compose exec -T backend test -d /app/uploads 2>/dev/null; then
      break
    fi
    sleep 1
  done
  docker compose exec -T backend sh -c 'rm -rf /app/uploads/*' || true
  docker compose exec -T backend tar xzf - -C /app/uploads < "$UPLOADS_PLAIN"
fi

echo "==> Starting the stack"
docker compose up -d

echo
echo "Restore complete. Verify with: curl -fsS http://localhost:${HTTP_PORT:-8080}/healthz"
