# ---------------------------------------------------------------------------
# Infra Inventory System API image (multi-stage, non-root)
# ---------------------------------------------------------------------------

FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS builder
WORKDIR /app

# Debian mirrors are configurable so restricted build networks can point at an
# internal mirror. The fallback mirror keeps builds working when the default
# deb.debian.org host is blocked but the public internet is otherwise reachable.
ARG DEBIAN_MIRROR=http://deb.debian.org/debian
ARG DEBIAN_SECURITY_MIRROR=http://deb.debian.org/debian-security
ARG DEBIAN_FALLBACK_MIRROR=http://mirror.rackspace.com/debian
ARG DEBIAN_FALLBACK_SECURITY_MIRROR=http://mirror.rackspace.com/debian-security

RUN set -eux; \
  for pair in "$DEBIAN_MIRROR|$DEBIAN_SECURITY_MIRROR" "$DEBIAN_FALLBACK_MIRROR|$DEBIAN_FALLBACK_SECURITY_MIRROR"; do \
    mirror="${pair%%|*}"; \
    security="${pair#*|}"; \
    printf 'Types: deb\nURIs: %s\nSuites: bookworm bookworm-updates\nComponents: main\nSigned-By: /usr/share/keyrings/debian-archive-keyring.gpg\n\nTypes: deb\nURIs: %s\nSuites: bookworm-security\nComponents: main\nSigned-By: /usr/share/keyrings/debian-archive-keyring.gpg\n' "$mirror" "$security" > /etc/apt/sources.list.d/debian.sources; \
    rm -rf /var/lib/apt/lists/*; \
    if apt-get update -o Acquire::Retries=2 && apt-cache show openssl >/dev/null 2>&1; then break; fi; \
  done; \
  apt-get install -y -o Acquire::Retries=2 --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/

RUN npm ci --workspace @infravault/shared --workspace @infravault/backend --include-workspace-root

COPY packages/shared packages/shared
COPY backend backend

RUN npm run build -w @infravault/shared \
  && npm run build -w @infravault/backend

# ---------------------------------------------------------------------------
# Runtime
# ---------------------------------------------------------------------------

FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS runner
ENV NODE_ENV=production
WORKDIR /app

# Same configurable mirror fallback as the builder stage. The runtime keeps
# curl for the container healthcheck.
ARG DEBIAN_MIRROR=http://deb.debian.org/debian
ARG DEBIAN_SECURITY_MIRROR=http://deb.debian.org/debian-security
ARG DEBIAN_FALLBACK_MIRROR=http://mirror.rackspace.com/debian
ARG DEBIAN_FALLBACK_SECURITY_MIRROR=http://mirror.rackspace.com/debian-security

RUN set -eux; \
  for pair in "$DEBIAN_MIRROR|$DEBIAN_SECURITY_MIRROR" "$DEBIAN_FALLBACK_MIRROR|$DEBIAN_FALLBACK_SECURITY_MIRROR"; do \
    mirror="${pair%%|*}"; \
    security="${pair#*|}"; \
    printf 'Types: deb\nURIs: %s\nSuites: bookworm bookworm-updates\nComponents: main\nSigned-By: /usr/share/keyrings/debian-archive-keyring.gpg\n\nTypes: deb\nURIs: %s\nSuites: bookworm-security\nComponents: main\nSigned-By: /usr/share/keyrings/debian-archive-keyring.gpg\n' "$mirror" "$security" > /etc/apt/sources.list.d/debian.sources; \
    rm -rf /var/lib/apt/lists/*; \
    if apt-get update -o Acquire::Retries=2 && apt-cache show openssl >/dev/null 2>&1; then break; fi; \
  done; \
  apt-get install -y -o Acquire::Retries=2 --no-install-recommends openssl ca-certificates curl \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 1001 nodeapp \
  && useradd --system --uid 1001 --gid nodeapp --home /app nodeapp

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/

RUN npm ci --omit=dev --workspace @infravault/shared --workspace @infravault/backend --include-workspace-root \
  && npm cache clean --force

# The Prisma client is generated in the builder; copy it so the runtime does not
# need a compiler toolchain or a network round-trip.
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client

COPY --from=builder /app/packages/shared/dist packages/shared/dist
COPY --from=builder /app/backend/dist backend/dist
COPY backend/prisma backend/prisma
COPY backend/docker-entrypoint.sh backend/docker-entrypoint.sh

RUN mkdir -p /app/uploads && chown -R nodeapp:nodeapp /app/uploads /app/backend

USER nodeapp
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD curl -fsS http://127.0.0.1:4000/healthz || exit 1

WORKDIR /app/backend
ENTRYPOINT ["/bin/sh", "/app/backend/docker-entrypoint.sh"]
CMD ["node", "dist/server.js"]
