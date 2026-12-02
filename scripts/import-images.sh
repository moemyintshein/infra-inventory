#!/usr/bin/env bash
# Loads an Infra Inventory System image archive created by ./scripts/export-images.sh.
#
#   ./scripts/import-images.sh infravault-images-20260101T000000Z.tar
#   sudo ./scripts/import-images.sh /media/usb/infravault-images-*.tar
#
# The archive (Docker or Podman format) is verified against its .sha256 file
# when present, then loaded into the local engine.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

ENGINE="${CONTAINER_ENGINE:-}"
SKIP_VERIFY=0
FILE=""

usage() {
  sed -n '2,10p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

while [ $# -gt 0 ]; do
  case "$1" in
    --engine)
      ENGINE="${2:-}"
      shift
      ;;
    --no-verify) SKIP_VERIFY=1 ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      FILE="$1"
      ;;
  esac
  shift
done

if [ -z "$FILE" ]; then
  echo "usage: $0 <infravault-images.tar> [--engine docker|podman] [--no-verify]" >&2
  exit 1
fi

if [ ! -f "$FILE" ]; then
  echo "error: archive '$FILE' not found" >&2
  exit 1
fi

if [ -z "$ENGINE" ]; then
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    ENGINE=docker
  elif command -v podman >/dev/null 2>&1 && podman info >/dev/null 2>&1; then
    ENGINE=podman
  elif command -v podman >/dev/null 2>&1; then
    ENGINE=podman
  else
    echo "error: neither docker nor podman was found" >&2
    exit 1
  fi
fi

ARCHIVE_DIR="$(cd "$(dirname "$FILE")" && pwd)"
ARCHIVE_NAME="$(basename "$FILE")"
CHECKSUM_FILE="$ARCHIVE_DIR/$ARCHIVE_NAME.sha256"

if [ "$SKIP_VERIFY" != "1" ] && [ -f "$CHECKSUM_FILE" ]; then
  echo "==> Verifying checksum"
  if (cd "$ARCHIVE_DIR" && sha256sum -c "$ARCHIVE_NAME.sha256" >/dev/null); then
    echo "    OK"
  else
    echo "error: checksum verification failed for $FILE" >&2
    echo "       Re-copy the archive, or use --no-verify if you trust it." >&2
    exit 1
  fi
fi

echo "==> Loading images with $ENGINE (this can take a few minutes)"
if ! "$ENGINE" load -i "$FILE"; then
  echo >&2
  echo "error: '$ENGINE load' failed." >&2
  echo "Rootless Podman: a root-owned archive or prior rootful load can block the import." >&2
  echo "Try 'sudo $ENGINE load -i $FILE' or fix ownership of the image store." >&2
  exit 1
fi

echo
echo "Loaded images:"
"$ENGINE" images --format '{{.Repository}}:{{.Tag}}' \
  | grep -E '^(infravault|postgres|redis|nginx)' \
  | sort \
  | sed 's/^/  /' || true

echo
echo "Next steps on this server:"
echo "  1. Copy/verify .env (APP_URL, CORS_ORIGINS, secrets, COOKIE_SECURE=true)"
echo "  2. Generate a certificate for this host:"
echo "       CERT_HOSTS=\"<host-or-ip>\" ./scripts/generate-self-signed-cert.sh"
echo "  3. Start without rebuilding:"
echo "       sudo podman-compose up -d --no-build      # plain 'up -d' also works once images are loaded"
echo "  4. If the database is new, create the administrator:"
echo "       ADMIN_EMAIL=... ADMIN_PASSWORD='...' ./scripts/bootstrap-admin.sh"
echo "  5. Verify: curl -fsSk https://localhost/api/v1/health"
