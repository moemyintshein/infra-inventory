# ---------------------------------------------------------------------------
# Infra Inventory System discovery worker image (reuses the backend build)
# ---------------------------------------------------------------------------

FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS builder
WORKDIR /app

# Configurable Debian mirror with a public fallback for restricted networks.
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

FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS runner
ENV NODE_ENV=production
WORKDIR /app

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

COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --from=builder /app/packages/shared/dist packages/shared/dist
COPY --from=builder /app/backend/dist backend/dist
COPY backend/prisma backend/prisma

RUN mkdir -p /app/uploads && chown -R nodeapp:nodeapp /app/uploads /app/backend

USER nodeapp
EXPOSE 4001

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:4001/healthz || exit 1

WORKDIR /app/backend
CMD ["node", "dist/worker/index.js"]
