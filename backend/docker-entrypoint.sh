#!/bin/sh
# Applies pending Prisma migrations before the API starts.
# Never use `prisma db push` in production: migrations are the source of truth.
set -eu

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "[entrypoint] applying database migrations"
  node /app/node_modules/prisma/build/index.js migrate deploy --schema /app/backend/prisma/schema.prisma
fi

if [ "${RUN_SEED:-false}" = "true" ]; then
  echo "[entrypoint] seeding reference data"
  node /app/backend/dist/scripts/seed.js
fi

exec "$@"
