# Troubleshooting

## Sign-in and sessions

| Symptom | Cause | Resolution |
| --- | --- | --- |
| “Invalid email or password”, even with the right password | Account locked after repeated failures, or password reset | Wait for `LOGIN_LOCK_MINUTES` or have an administrator clear the lock/reset the password |
| Browser warns about the certificate | Self-signed certificate not trusted | Import `certs/ca.crt`, or install a real certificate |
| `nginx` exits with `cannot load certificate` | `certs/fullchain.pem` or `privkey.pem` missing | Run `./scripts/generate-self-signed-cert.sh` |
| Sign-in succeeds but every request returns 401 | `JWT_ACCESS_SECRET` changed, or the account was disabled | Sign in again; check the user is active |
| Session drops immediately after sign-in when browsing `http://` | The refresh cookie is `Secure` (`COOKIE_SECURE=true`) | Browse `https://` — port 80 redirects automatically |
| “You must change your password before continuing” | `mustChangePassword` is set (bootstrap or reset) | Complete the change-password flow; all sessions are then revoked |
| “Too many sign-in attempts” | Login rate limit or account lock | Wait, then retry with the correct password |
| Refresh loop / repeated sign-outs | Reverse proxy and API disagree on scheme or origin | Ensure `X-Forwarded-Proto` is set and `CORS_ORIGINS` matches the public origin |

## API and containers

```bash
docker compose ps
docker compose logs --tail=200 backend
docker compose logs --tail=100 nginx
docker compose exec backend curl -fsS http://127.0.0.1:4000/readyz
```

| Symptom | Cause | Resolution |
| --- | --- | --- |
| `readyz` returns `database: false` | PostgreSQL not healthy, wrong credentials, migration failure | Check `docker compose logs postgres` and `DATABASE_URL`; run migrations |
| Backend container exits immediately | Missing/invalid environment variable | The process logs the failing variable at startup |
| `worker` unhealthy | Redis unavailable or port conflict | Check `REDIS_URL`, `REDIS_PASSWORD`, `docker compose logs redis` |
| 502 from nginx | Backend or frontend container unhealthy | `docker compose ps`; check service logs |
| `npm error code ECONNRESET` / `ETIMEDOUT` during `docker build` | Build host cannot reach `registry.npmjs.org` reliably | Retry, configure a proxy/registry mirror, or build elsewhere and use `scripts/export-images.sh` |
| `requested access to the resource is denied` for `infravault_backend` | The build failed, so Compose tried to pull a non-existent local image | Fix the build, or import the images with `scripts/import-images.sh`, then `up -d --no-build` |
| `HEALTHCHECK is not supported for OCI image format` (Podman) | Podman drops image-level health checks | Harmless — Compose health checks still run |
| CORS errors in the browser | `CORS_ORIGINS` does not include the UI origin | Add the exact scheme/host/port and recreate the backend |
| 413 on uploads | File exceeds `MAX_UPLOAD_MB` or nginx limit | Raise both the environment value and `client_max_body_size` |
| Site times out on `https://<host>:8443` although all containers are healthy | Docker's bridge subnet overlaps an existing host/VPN route, so the host loses the route to the container bridge | The Compose network is pinned to `10.250.250.0/24`; change that subnet if it also conflicts, then `docker compose down && docker compose up -d` |
| vCenter test fails with `ENOTFOUND` | Docker DNS cannot resolve the vCenter hostname | Set `VCENTER_HOSTNAME` / `VCENTER_IP` in `.env`, or add an internal DNS record |
| vCenter test fails with `UNABLE_TO_VERIFY_LEAF_SIGNATURE` or `SELF_SIGNED_CERT_IN_CHAIN` | The VMware VMCA root is not trusted | Install `certs/vmca-root.crt` and recreate `backend`/`worker`, or enable **Skip TLS certificate verification** for that integration (lab only); see [integration-guide.md](integration-guide.md#vmware-vsphere-phase-3) |
| vCenter test fails with `ERR_TLS_CERT_ALTNAME_INVALID` | The integration uses the IP address instead of the DNS name | Use the certificate's DNS name in the endpoint |
| vCenter test returns 401/403 | The account or username format is wrong | Use `user@vsphere.local` (or your identity source format) and confirm the account is not locked |
| Storage discovery fails with `HTTP 403` on a PowerStore resource | The credential is allowed to read other resources but is denied on this endpoint (common for restricted monitoring accounts on `/storage_systems` or `/pool`) | The provider now uses `/appliance` and `/volume`; use an account with Storage Admin/read privileges if you need other resources, or override `config.paths` |
| Unity discovery returns `HTTP 302` to `/cas/login` | Unity did not accept the REST request as authenticated and redirected to the Unisphere/CAS login page | Use a Unity account/password that can authenticate to the REST API, or enable REST API access for that account. Alternatively set `config.inventory` to an exported JSON document |

## Database

```bash
docker compose exec postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c '\dt'
docker compose exec backend node /app/node_modules/prisma/build/index.js migrate status --schema /app/backend/prisma/schema.prisma
```

- **Migration failure on upgrade** — restore the pre-upgrade backup, inspect the failing migration, and re-run `migrate deploy` after correction. Never use `db push`.
- **Lost database password** — update it in PostgreSQL, then in `.env`, then recreate the backend/worker.
- **Data appears reset** — you are likely pointing at a different database volume. Check `docker volume ls` and `DATABASE_URL`.
- **Disk full** — inspect `docker system df`; prune old images and review the `postgres_data` volume size.

## Search and performance

- Global search requires at least two characters and relies on trigram indexes created by the initial migration. If search is slow after a manual schema change, verify the indexes exist:
  ```sql
  SELECT indexname FROM pg_indexes WHERE tablename = 'assets' AND indexname LIKE '%trgm%';
  ```
- Large lists are paginated server-side. Increase `pageSize` deliberately (maximum 200).
- Very large estates: raise PostgreSQL memory limits and review the `deploy.resources` block.

## Import

| Symptom | Explanation |
| --- | --- |
| “Row 3 · hostname is required” | Validation is strict; fix the file and re-upload |
| “Environment not found” | Environment names must match the configured reference data |
| “Subnet not found” | For IP imports, the subnet CIDR must already exist |
| Commit refused | Imports are all-or-nothing; fix every validation error first |
| Duplicates updated unexpectedly | Choose **Skip existing** instead of **Update existing** |
| File no longer available | Uploads are stored on the app volume; re-run the preview if the file was cleaned up |

## Backups and restore

- `backup.sh` requires the stack to be running (it uses `docker compose exec`).
- `pg_restore` errors about active connections: the restore script stops application containers first.
- After restoring, confirm `/healthz`, sign in, and check Dashboard counts.
- Always retain `.env` and `ENCRYPTION_KEY` alongside database backups — encrypted credentials depend on them.

## Access problems

| Symptom | Cause |
| --- | --- |
| Menu items missing | Your role lacks the corresponding `:read` permission — this is expected |
| 403 “You do not have permission” | Backend RBAC rejected the action; request the permission from an administrator |
| Cannot remove an administrator role | The last active administrator is protected |
| Cannot delete a role | The role is a system role or is assigned to users |
| Cannot delete an environment/location/type | Records still reference it |

## Logs to collect for support

```bash
docker compose ps
docker compose logs --since=1h backend worker nginx postgres
docker compose exec backend curl -fsS http://127.0.0.1:4000/readyz
```

Include the `requestId` returned in the API error body — backend logs correlate on it.
