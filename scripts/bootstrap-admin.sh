#!/usr/bin/env bash
# Creates the initial Infra Inventory System administrator inside the running stack.
#
#   ADMIN_EMAIL=... ADMIN_PASSWORD='...' ./scripts/bootstrap-admin.sh
#
# The account is created only when no active user exists. The password must meet
# the policy (12+ characters, upper/lowercase, number, symbol).
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ -z "${ADMIN_EMAIL:-}" ] || [ -z "${ADMIN_PASSWORD:-}" ]; then
  echo "error: ADMIN_EMAIL and ADMIN_PASSWORD must be set" >&2
  echo "example: ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='StrongPass!2026' $0" >&2
  exit 1
fi

docker compose run --rm \
  -e ADMIN_EMAIL="$ADMIN_EMAIL" \
  -e ADMIN_PASSWORD="$ADMIN_PASSWORD" \
  -e RUN_MIGRATIONS=false \
  -e RUN_SEED=false \
  backend node dist/scripts/bootstrap-admin.js
