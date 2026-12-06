# Deployment guide

Infra Inventory System ships as a six-service Docker Compose stack: **nginx**, **frontend**, **backend**, **worker**, **postgres** and **redis**.

## 1. Requirements

| Resource | Minimum | Recommended |
| --- | --- | --- |
| CPU | 2 vCPU | 4 vCPU |
| RAM | 4 GB | 8 GB |
| Disk | 20 GB free | 100 GB+ (database and attachments) |
| OS | Linux with Docker Engine 24+ and Compose v2 | Ubuntu 22.04/24.04 LTS |
| Ports | 80 (redirect/health) and 443 (HTTPS) | 443 behind a real certificate; 80 redirect only |

Only nginx publishes a host port. PostgreSQL and Redis are never exposed.

## 2. Prepare the environment

```bash
cp .env.example .env
./scripts/generate-secrets.sh
```

Paste each generated value into `.env`. The important variables:

| Variable | Purpose |
| --- | --- |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Database credentials |
| `REDIS_PASSWORD` | Redis authentication on the private network |
| `DATABASE_URL`, `REDIS_URL` | Must match the credentials above; compose overrides the hostnames |
| `JWT_ACCESS_SECRET` | Signs access tokens; at least 32 random bytes |
| `ENCRYPTION_KEY` | Base64-encoded 32-byte AES-256-GCM key for integration secrets |
| `COOKIE_SECURE` | `true` (required — the stack serves HTTPS) |
| `CORS_ORIGINS` | Comma-separated browser origins (normally your public URL) |
| `APP_URL`, `HTTP_PORT`, `HTTPS_PORT` | Public HTTPS URL and nginx host ports (80 redirects, 443 serves TLS) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Used once by the bootstrap script; remove afterwards |
| `SEED_DEMO` | `true` loads a realistic demo inventory when the database is empty |

> Changing `ENCRYPTION_KEY` after storing integration credentials makes those secrets unreadable. Back up the key with your database backups.

Generate the self-signed certificate (or place a real certificate in `./certs`, see below):

```bash
./scripts/generate-self-signed-cert.sh
# hostname/IP overrides: CERT_HOSTS="infravault.lan,10.0.0.5" ./scripts/generate-self-signed-cert.sh
```

Start the stack:

```bash
docker compose up -d --build
docker compose ps
```

Backend and worker builds try the default Debian mirror first, then a public fallback mirror. On restricted networks, point the build at an internal mirror instead:

```bash
docker compose build \
  --build-arg DEBIAN_MIRROR=http://apt.internal.example/debian \
  --build-arg DEBIAN_SECURITY_MIRROR=http://apt.internal.example/debian-security \
  backend worker
```

See [Engineering standards](engineering-standards.md#container-builds) for the full convention.

On first start the backend applies Prisma migrations and seeds reference data (permissions, roles, asset types, environments, locations, operating systems, default settings). Nothing is deleted by seeding.

## 3. Create the administrator

No default password exists. Bootstrap is idempotent and only creates a user when none are present:

```bash
ADMIN_EMAIL=admin@example.com \
ADMIN_PASSWORD='YourStrong!Pass2026' \
./scripts/bootstrap-admin.sh
```

The account is created with **must change password** enabled by default (`ADMIN_MUST_CHANGE_PASSWORD=false` to disable). Remove `ADMIN_PASSWORD` from `.env` afterwards.

Sign in at `https://localhost` (or `https://<host>` if you issued the certificate for another name). Port 80 redirects to HTTPS.

## 4. Verify the deployment

```bash
curl -fsS http://localhost/healthz                   # edge proxy (plain HTTP probe)
curl -fsSk https://localhost/healthz                 # TLS edge
curl -fsSk https://localhost/api/v1/health           # API through TLS
docker compose exec backend curl -fsS http://127.0.0.1:4000/readyz
docker compose exec worker curl -fsS http://127.0.0.1:4001/healthz
docker compose exec postgres pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"
```

Check that PostgreSQL data survives a restart:

```bash
docker compose restart postgres
docker compose exec backend curl -fsS http://127.0.0.1:4000/readyz
```

Check the audit trail and asset counts change after creating a record in the UI.

## 5. HTTPS

TLS is enabled by default. nginx terminates it on port 443, redirects port 80 to HTTPS, and forwards `X-Forwarded-Proto: https` to the API. The refresh cookie is `Secure` and `SameSite=Strict`, so `COOKIE_SECURE=true` is required.

### 5.1 Self-signed certificate (development / staging)

```bash
./scripts/generate-self-signed-cert.sh
```

This creates a local certificate authority and a server certificate in `./certs`:

| File | Purpose |
| --- | --- |
| `fullchain.pem` | Served by nginx (leaf + CA) |
| `privkey.pem` | Private key (mode 600) |
| `ca.crt` | Import into your browser/OS trust store to avoid warnings |
| `ca.key` | Local CA key — keep private, never commit |

SANs always include `localhost` and `127.0.0.1`. Add the hostname or IP you actually browse to:

```bash
CERT_HOSTS="infravault.lan,10.0.0.5" FORCE=1 ./scripts/generate-self-signed-cert.sh
```

Then set `.env` and recreate nginx:

```
APP_URL=https://infravault.lan
CORS_ORIGINS=https://infravault.lan
COOKIE_SECURE=true
```

```bash
docker compose up -d --force-recreate nginx
```

Trusting the CA is optional but gives a clean browser experience:

- **Linux (Firefox/Chrome)** — import `certs/ca.crt` into the system store:
  `sudo cp certs/ca.crt /usr/local/share/ca-certificates/infravault-ca.crt && sudo update-ca-certificates`
- **macOS** — double-click `ca.crt`, add to *System* keychain, then set it to *Always Trust*.
- **Windows** — import into *Trusted Root Certification Authorities*.
- **Browser only** — Firefox Settings → Privacy & Security → Certificates → Authorities → Import.

Without trusting the CA, browsers show a warning on first visit; the application still works after accepting it.

### 5.2 Real certificate (production)

No configuration change is needed — replace the two files and restart nginx:

```bash
cp /path/to/fullchain.pem certs/fullchain.pem
cp /path/to/privkey.pem   certs/privkey.pem
chmod 600 certs/privkey.pem
docker compose up -d --force-recreate nginx
```

Use a `fullchain.pem` that includes intermediate certificates. Set `APP_URL` and `CORS_ORIGINS` to the public hostname and keep `COOKIE_SECURE=true`. If port 80 is reachable from the internet, HTTP-01 ACME challenges can be served by the redirect server; otherwise use DNS-01 or your organisation's certificate process.

Certificates are read at nginx start/reload, so renewals require recreating (or reloading) the nginx container. Add that to your renewal automation.

### 5.3 Custom host ports

`HTTP_PORT` and `HTTPS_PORT` in `.env` map the host ports. The redirect uses the hostname from the `Host` header, so if you publish HTTPS on a non-standard port, browsers are redirected to `https://<host>/` without that port. Keep `HTTPS_PORT=443` unless you also adjust the redirect in `nginx/conf.d/default.conf`.

### 5.4 Traefik instead of nginx

If you prefer Traefik, remove the `nginx` service and point Traefik at `backend:4000` and `frontend:8080`, keeping the same routing: `/api/*` → backend, everything else → frontend, with TLS termination and `X-Forwarded-Proto: https`. The certificate files and `COOKIE_SECURE=true` semantics are identical. The shipped Compose file and configuration use nginx.

## 6. Backups

`scripts/backup.sh` writes a PostgreSQL custom-format dump, a tarball of uploaded attachments and a SHA-256 checksum file. When `BACKUP_AGE_RECIPIENT` is set, every artifact is encrypted with [age](https://age-encryption.org/) and the plaintext is removed.

```bash
./scripts/backup.sh                    # into ./backups
./scripts/backup.sh /mnt/backup        # custom destination
BACKUP_KEEP_DAYS=30 ./scripts/backup.sh
```

Create the key pair on a machine that is not the application server and keep the private key offline:

```bash
age-keygen -o backup-age-identity.txt
# put the printed public key in .env as BACKUP_AGE_RECIPIENT
# store backup-age-identity.txt in your secrets manager / offline media
```

Set `BACKUP_REQUIRE_ENCRYPTION=true` in production so a missing recipient fails the backup instead of silently writing plaintext. Optionally set `BACKUP_RCLONE_REMOTE=remote:infravault-backups` to copy each backup offsite; the script uses rclone's configured credentials.

Schedule it with cron, for example nightly at 01:30:

```
30 1 * * * cd /opt/infravault && ./scripts/backup.sh >> /var/log/infravault-backup.log 2>&1
```

Verify the latest backup without touching production data. The script decrypts when needed, checks the SHA-256 sums, lists the uploads archive, restores the database into a scratch database, checks `_prisma_migrations`, users and assets, then drops the scratch database:

```bash
./scripts/backup-verify.sh
./scripts/backup-verify.sh backups/infravault-db-20260101T013000Z.dump
```

Run verification nightly or weekly from cron. Test a full restore into a non-production environment regularly:

```bash
FORCE=1 ./scripts/restore.sh backups/infravault-db-20260101T013000Z.dump \
                             backups/infravault-uploads-20260101T013000Z.tar.gz
```

Encrypted backups are restored the same way; set `BACKUP_AGE_IDENTITY` to the private key path and pass the `.age` files. `restore.sh` verifies the checksum, stops application containers, restores the database in a single transaction, restores attachments, then brings the stack back up. Verify `/healthz` and sign in afterwards.

Also copy `.env` (or at least `ENCRYPTION_KEY`) to the backup location — without it, encrypted integration credentials cannot be decrypted.

## 6.1 Monitoring (optional)

The API and worker expose Prometheus metrics on `/metrics` when `METRICS_TOKEN` is set. The endpoint requires `Authorization: Bearer <token>` and returns 404 when no token is configured. nginx deliberately returns 404 for `/metrics`; scrape the containers over the private Docker network.

```bash
echo "$METRICS_TOKEN" > monitoring/metrics-token   # same value as .env
chmod 600 monitoring/metrics-token
docker compose -f docker-compose.monitoring.yml up -d
```

Prometheus listens on `127.0.0.1:9090` and Grafana on `127.0.0.1:3001` (default login `admin` / `GRAFANA_ADMIN_PASSWORD`). The dashboard is provisioned from `monitoring/grafana/dashboards/infravault.json` and the alert rules cover 5xx rate, p95 latency, queue backlog, discovery failures and dependency health. If your Compose project is not named `infraInventory`, set `INFRAVAULT_NETWORK` to the network reported by `docker network ls | grep infravault_net`.

## 7. Air-gapped or constrained networks (image transfer)

Build the images once on a machine with registry access, then copy the tarball.
This avoids `npm`/Docker Hub access entirely on the target and also covers very
slow or flaky links where `npm ci` times out.

**On the source machine** (where the stack builds successfully):

```bash
./scripts/export-images.sh                 # backend, worker, frontend
./scripts/export-images.sh --with-base     # also postgres, redis, nginx
./scripts/export-images.sh --build         # build first, then export
```

Output:

```
images/infravault-images-<timestamp>.tar          (~250 MB for the app images)
images/infravault-images-<timestamp>.tar.sha256
```

**On the target server:**

```bash
sudo ./scripts/import-images.sh images/infravault-images-<timestamp>.tar
sudo podman-compose up -d --no-build        # or: sudo docker compose up -d --no-build
```

If your `podman-compose` version does not recognise `--no-build`, plain
`up -d` is safe once the images are loaded — Compose only rebuilds when asked
or when the image is absent.

Notes:

- Docker-written archives load cleanly with Podman, and vice versa.
- Run the import with the same privileges that run the stack. Rootless Podman
  stores images per user; a `sudo` load will not be visible to a rootless user.
- `docker-compose.yml` pins stable image names (`infravault-backend:latest`,
  `infravault-worker:latest`, `infravault-frontend:latest`), so `--no-build`
  always resolves the imported images.
- Custom tags can be exported explicitly:
  `IMAGE_BACKEND=registry.example.com/infravault-backend:1.0 ./scripts/export-images.sh`
- Include `--with-base` when the target cannot reach Docker Hub at all;
  otherwise Postgres, Redis and nginx are pulled on first start.
- The checksum file is verified automatically on import (`--no-verify` skips it).
- Images carry no data: the database and uploads still move with
  `scripts/backup.sh` / `scripts/restore.sh` (section 6), and `ENCRYPTION_KEY`
  must match if encrypted credentials are restored.

## 8. Upgrades

```bash
git pull
docker compose build
docker compose up -d
```

- Migrations run automatically in the backend entrypoint (`prisma migrate deploy`).
- The worker does not run migrations.
- Never use `prisma db push` against a production database.
- Tag releases and take a backup before upgrading.
- The API is rolling-restart safe for short windows; the worker restarts independently.

## 9. Operations

**Logs**

```bash
docker compose logs -f --tail=200 backend
docker compose logs -f nginx
```

Log rotation is configured via Compose (`max-size=10m`, `max-file=5`). Nginx access/error logs are also persisted in the `nginx_logs` volume.

**Resource limits** are defined per service under `deploy.resources.limits`. Adjust for larger inventories; PostgreSQL benefits most from memory.

**Tuning tips**

- Increase `DATABASE_URL` connection limits only alongside PostgreSQL `max_connections`.
- Keep Redis persistence enabled (`appendonly yes`) for rate-limit and revocation state.
- Set `RATE_LIMIT_POINTS` and `LOGIN_MAX_ATTEMPTS` according to your exposure.
- `TZ=UTC` is enforced in containers; timestamps are stored in UTC.

**Secret rotation**

- JWT secret: rotate during a maintenance window; all sessions are invalidated.
- Encryption key: requires re-encrypting stored credentials (plan a migration) — do not rotate blindly.
- User password resets are performed in Administration → Users.

**Demo data** can be enabled with `SEED_DEMO=true` on a fresh database. It only loads when zero assets exist and never overwrites real records.

## 10. Production checklist

- [ ] Strong, unique `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `JWT_ACCESS_SECRET`, `ENCRYPTION_KEY`
- [ ] `.env` permissions restricted (`chmod 600`) and excluded from source control
- [ ] Real certificate installed in `certs/` (not the self-signed one), `COOKIE_SECURE=true`, HTTP redirected to HTTPS
- [ ] Administrator bootstrapped and `ADMIN_PASSWORD` removed from the environment
- [ ] Nightly backups scheduled and a restore rehearsed
- [ ] Host firewall exposes only the nginx port(s)
- [ ] Container health checks green (`docker compose ps`)
- [ ] Audit log reviewed after initial configuration
- [ ] Outbound access from the backend network only to required integration endpoints
