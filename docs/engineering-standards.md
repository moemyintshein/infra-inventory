# Engineering standards

These standards apply repository-wide. New features should follow them rather than re-implementing local variants.

## Container builds

- Application images must build without requiring `apt-get` to reach `deb.debian.org` specifically.
- The backend and worker Dockerfiles expose these build arguments:
  - `DEBIAN_MIRROR` — default `http://deb.debian.org/debian`
  - `DEBIAN_SECURITY_MIRROR` — default `http://deb.debian.org/debian-security`
  - `DEBIAN_FALLBACK_MIRROR` — default `http://mirror.rackspace.com/debian`
  - `DEBIAN_FALLBACK_SECURITY_MIRROR` — default `http://mirror.rackspace.com/debian-security`
- The build tries the configured mirror first and falls back automatically. Point the args at an internal mirror when the environment blocks public Debian hosts:
  ```bash
  docker compose build \
    --build-arg DEBIAN_MIRROR=http://apt.internal.example/debian \
    --build-arg DEBIAN_SECURITY_MIRROR=http://apt.internal.example/debian-security \
    backend worker
  ```
- Frontend builds must remain dependency-only (`npm ci` + `vite build`) and must not install OS packages.
- Do not add the external `# syntax=docker/dockerfile:1.7` directive unless a Dockerfile actually needs a newer frontend feature. The default BuildKit parser works for these files and avoids a Docker Hub dependency during builds.
- Pin production base images by digest when your registry policy requires immutable builds.

## Integration TLS

- Trusted certificates are the default. Install the issuing CA (for VMware, the VMCA root) into the backend and worker containers.
- When a lab/self-signed endpoint must be supported, use the per-integration `config.skipTlsVerify` flag surfaced as **Skip TLS certificate verification** in Discovery.
- Implement TLS opt-outs with `backend/src/lib/tls-fetch.ts` so verification is disabled only for that integration's requests. Do not use process-wide `NODE_TLS_REJECT_UNAUTHORIZED=0`.
- Discovery providers and connection tests must use `fetchWithTlsPolicy(..., shouldSkipTlsVerify(integration.config))` instead of plain `fetch` for provider HTTP calls.

## Inventory exports

Every inventory export uses the same contract so the UI, API and documentation stay consistent.

### UI

- Use `frontend/src/components/shared/export-menu.tsx` (`<ExportMenu />`) — do not build page-specific CSV/XLSX buttons.
- The component:
  - renders only when the user has `export:run`
  - offers **Export CSV** and **Export XLSX**
  - passes the page's active filters, with `page`/`pageSize` omitted
  - reports failures with a toast
- Tabs export the active tab only. Examples: Network devices/VLANs/subnets/IPs, Services catalogue/installed/ports/web, every VMware tab.
- Reports use the same component (`ExportMenu path={"/reports/<key>/export"}`).

### Backend

- Build files with `backend/src/lib/export.ts`:
  - `buildExportFile(name, columns, rows, format)`
  - `sendExport(...)` or `sendExportFile(...)`
  - `EXPORT_ROW_LIMIT` (5,000 rows)
- Do **not** re-implement CSV escaping, XLSX generation or file headers in a module.
- Every export route:
  - requires `export:run`
  - accepts `format=csv|xlsx` (default `csv`)
  - accepts the same filter parameters as its list endpoint
  - returns `Content-Disposition: attachment` with a timestamped `infravault-<entity>-<date>.<ext>` filename
- CSV output is UTF-8 with a BOM. XLSX output has bold headers and a frozen header row.
- Column labels are human-readable; keys map to the row values.
- Keep exports read-only and free of side effects unless a documented business rule requires auditing.

### Documentation

- Add new export endpoints to `backend/src/api-docs/openapi.ts`.
- Mention user-facing export behaviour in `docs/user-guide.md`.
- Add or update an integration test covering format, filename, filters and permission denial.
