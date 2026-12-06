<p align="center">
  <img src="frontend/public/logo.png" width="112" height="112" alt="Infra Inventory System logo" />
</p>

<h1 align="center">Infra Inventory System</h1>

<p align="center">
  <strong>Open-source infrastructure inventory and Configuration Management Database (CMDB)</strong>
</p>

<p align="center">
  Self-hosted inventory for servers, virtual machines, VMware, Kubernetes, storage, network, applications, services, IP addresses, documentation and operations.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-1d4ed8.svg" /></a>
  <img alt="Node.js 22" src="https://img.shields.io/badge/node-22-339933.svg" />
  <img alt="PostgreSQL 17" src="https://img.shields.io/badge/postgresql-17-4169e1.svg" />
  <img alt="Docker Compose" src="https://img.shields.io/badge/docker-compose-2496ed.svg" />
  <a href="CHANGELOG.md"><img alt="Release 1.0.0" src="https://img.shields.io/badge/release-1.0.0-0f172a.svg" /></a>
</p>

Infra Inventory System centralises infrastructure inventory and operational knowledge in a single searchable system. It is designed to be run on your own infrastructure with Docker Compose, without sending inventory data to a third party.

---

## Highlights

| Area | Capability |
| --- | --- |
| **Inventory** | Physical servers, virtual machines, hypervisors, storage systems, network devices, applications, services, TCP/UDP ports and web endpoints. Any asset can carry a searchable **code** and **category** |
| **VMware** | vCenter, datacenter, cluster, ESXi host, VM and datastore inventory — manual entry plus stable external identifiers for discovery adoption |
| **Kubernetes** | Read-only clusters, namespaces, nodes, workloads, pods, services, ingress and persistent storage with service-account discovery |
| **Storage** | Dell PowerStore / Unity / PowerProtect and generic SAN/NAS, pools, volumes, LUNs, host mappings, capacity snapshots |
| **Network** | Devices, interfaces, VLANs, subnets (CIDR-validated) and IPAM with duplicate-assignment protection |
| **CMDB** | Directed relationships, React Flow topology, impact analysis, verified vs inferred links, tags, custom fields, saved views, lifecycle/commercial metadata, attachments and a data quality centre |
| **Discovery** | Queue/worker execution, dry-run preview, manual-field protection, VMware, Ansible/AWX, Dell storage, SNMP/REST network providers, cron schedules, and asset-backed VMware/storage hierarchies |
| **Knowledge** | Markdown documentation with version history, tags, asset linking and attachments |
| **Operations** | Maintenance records, reports (CSV/XLSX), import wizard with preview, audit logs |
| **Security** | JWT + rotating refresh tokens, Argon2id, RBAC, encrypted credentials, rate limiting, audit trails |

---

## Technology

- **Frontend** — React 19, TypeScript, Vite, Tailwind CSS v4, Radix primitives (shadcn/ui patterns), TanStack Query, React Hook Form + Zod, Recharts, React Flow
- **Backend** — Node.js 22, Express 5, TypeScript, Prisma 6, PostgreSQL 17, Redis 7, BullMQ, Zod, JWT, Argon2id, Swagger/OpenAPI
- **Infrastructure** — Docker, Docker Compose, Nginx, multi-stage builds, non-root containers, health checks

---

## Architecture

```
                        ┌──────────────────────────────┐
  Browser ── HTTP ────► │  nginx (only published port) │
                        └───────────┬──────────────────┘
                                    │
                 ┌──────────────────┴───────────────────┐
                 ▼                                      ▼
        ┌────────────────┐                    ┌──────────────────┐
        │ frontend :8080 │                    │ backend :4000    │
        │ static build   │                    │ REST API         │
        └────────────────┘                    └────┬──────┬──────┘
                                                   │      │
                                     ┌─────────────▼─┐  ┌─▼──────────────┐
                                     │ postgres :5432│  │ redis :6379    │
                                     └───────────────┘  └─┬──────────────┘
                                                          │
                                                 ┌────────▼─────────┐
                                                 │ worker :4001     │
                                                 │ discovery queue  │
                                                 └──────────────────┘
```

Only nginx publishes a host port. PostgreSQL, Redis, the API, the worker and the frontend stay on the private Docker network.

---

## Quick start (Docker)

```bash
git clone https://github.com/<your-org>/infra-inventory.git infravault
cd infravault

# 1. Generate strong secrets and create the environment file
cp .env.example .env
./scripts/generate-secrets.sh        # paste the generated values into .env

# 2. Generate a self-signed TLS certificate (replaced by a real one later)
./scripts/generate-self-signed-cert.sh
#    optional: CERT_HOSTS="infravault.lan,10.0.0.5" ./scripts/generate-self-signed-cert.sh

# 3. Build and start the stack
docker compose up -d --build

# 4. Create the initial administrator (no default password exists)
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='YourStrong!Pass2026' ./scripts/bootstrap-admin.sh

# 5. Open the application
open https://localhost               # HTTP on port 80 redirects here
```

The certificate is issued by a local CA. Import `certs/ca.crt` into your browser or OS trust store to remove the warning, or accept the warning once. To use a real certificate, replace `certs/fullchain.pem` and `certs/privkey.pem` and restart nginx — no configuration change. See [docs/deployment.md](docs/deployment.md#https).

Reference data (permissions, roles, asset types, environments, locations, operating systems) is seeded automatically on first start. Demo inventory is **not** loaded unless `SEED_DEMO=true`.

API documentation: `https://localhost/api/v1/docs` — OpenAPI JSON at `/api/v1/openapi.json`.

> **HTTPS:** the stack serves TLS out of the box using a self-signed certificate generated by `scripts/generate-self-signed-cert.sh`. Only port 80 (redirect/health) and 443 are published; PostgreSQL, Redis, the API and the worker stay on the private network.
>
> **No registry access on the target server?** Build here, then move the images: `./scripts/export-images.sh` → copy the tarball → `./scripts/import-images.sh` there → `up -d --no-build`. See [docs/deployment.md](docs/deployment.md#7-air-gapped-or-constrained-networks-image-transfer).

---

## Kubernetes cluster discovery — step by step

The Kubernetes module provides read-only inventory of one or more clusters. Discovery imports clusters, namespaces, nodes, Deployments, StatefulSets, DaemonSets, pods, services, ingress, PersistentVolumes and PersistentVolumeClaims.

**Asset-backed records:** clusters, nodes and workloads.  
**Module-only records:** namespaces, pods, services, ingress, PVs and PVCs.

Discovery never starts, stops, scales, restarts or deletes cluster resources.

### 1. Verify the API endpoint

From the Docker host, confirm the cluster API is reachable and note the endpoint:

```bash
kubectl cluster-info
```

Example endpoint:

```text
https://api.cluster.example.com:6443
```

Use the DNS name covered by the API server certificate. An IP address only works when the certificate includes that IP.

### 2. Create a read-only service account

Apply this manifest in the target cluster:

```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: infravault-readonly
  namespace: kube-system
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: infravault-readonly
rules:
  - apiGroups: [""]
    resources:
      - nodes
      - namespaces
      - pods
      - services
      - persistentvolumes
      - persistentvolumeclaims
    verbs: ["get", "list"]
  - apiGroups: ["apps"]
    resources:
      - deployments
      - statefulsets
      - daemonsets
    verbs: ["get", "list"]
  - apiGroups: ["networking.k8s.io"]
    resources:
      - ingresses
    verbs: ["get", "list"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata:
  name: infravault-readonly
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: ClusterRole
  name: infravault-readonly
subjects:
  - kind: ServiceAccount
    name: infravault-readonly
    namespace: kube-system
```

### 3. Create a token

```bash
kubectl -n kube-system create token infravault-readonly
```

Copy the token. It is displayed once. Store it in a password manager or secret store.

### 4. Get the CA certificate (private CA only)

If the API server uses a private CA, read the certificate bundle:

```bash
kubectl config view --raw \
  -o jsonpath='{.clusters[0].cluster.certificate-authority-data}' \
  | base64 -d
```

Keep the PEM text for the integration config. If the certificate is issued by a publicly trusted CA, skip this step.

### 5. Add the credential

1. Sign in as an administrator or engineer.
2. Open **Discovery & Integrations**.
3. Click **Credential**.
4. Enter a name such as `k8s-prod-token`.
5. Set **Secret type** to `token`.
6. Paste the service-account token.
7. Save.

The secret is encrypted with AES-256-GCM and is never returned by the API.

### 6. Create the Kubernetes integration

1. Open **Discovery & Integrations → New integration**.
2. Set **Type** to `Kubernetes`.
3. Enter the API endpoint, e.g. `https://api.cluster.example.com:6443`.
4. Select the credential created in step 5.
5. Optionally set a cron schedule such as `0 2 * * *`.
6. Add the provider config:

```json
{
  "clusterName": "prod-cluster",
  "namespaceAllowlist": [],
  "namespaceExclude": ["kube-system"],
  "includeSystemNamespaces": true,
  "maxObjects": 5000,
  "caPem": "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----"
}
```

| Key | Default | Purpose |
| --- | --- | --- |
| `clusterName` | Integration name | Display name for the cluster |
| `namespaceAllowlist` | all | Import only these namespaces |
| `namespaceExclude` | none | Always skip these namespaces |
| `includeSystemNamespaces` | `true` | Include `kube-system`, `kube-public`, `kube-node-lease` |
| `labelSelector` | none | Label selector applied to every list call |
| `maxObjects` | `5000` | Safety cap per resource type, maximum 20,000 |
| `caPem` | system trust | Private CA bundle for the API server |
| `skipTlsVerify` | `false` | Lab-only TLS verification opt-out |

Leave **Skip TLS certificate verification** disabled unless this is a lab cluster with an untrusted certificate. Prefer `caPem` in production.

### 7. Test connectivity

Click **Test** on the integration row. A successful result reads:

```text
Kubernetes API accepted the service-account token
```

A `401` or `403` means the token is invalid, expired, or the `ClusterRoleBinding` is missing.

### 8. Preview the discovery

Click **Preview**. This is a dry run and writes nothing. Review:

- discovered node and workload counts
- namespace scope
- errors or authentication failures
- unexpected objects before the first write

### 9. Run discovery

Click **Run**. The worker will:

1. Create or update the cluster asset.
2. Create or update node assets.
3. Create or update workload assets.
4. Import namespaces, pods, services, ingress, PVs and PVCs.
5. Link pods to nodes and owning workloads.
6. Mark assets missing from this run as stale.

### 10. Verify the inventory

Open **Inventory → Kubernetes** and check each tab:

| Tab | What to verify |
| --- | --- |
| Clusters | Name, endpoint, version, node/pod counts |
| Namespaces | Namespace list and counts |
| Nodes | Status, roles, IP, capacity, pod count |
| Workloads | Replica health for Deployments, StatefulSets and DaemonSets |
| Pods | Phase, node, owner workload, restarts, requests |
| Services | Type, ClusterIP, external IPs, ports |
| Ingress | Class, hosts and TLS secrets |
| Storage | PV/PVC status, capacity and storage class |

Use **Open asset** in a node or workload row menu to confirm the CMDB link.

### 11. Schedule recurring discovery

Either keep the **Schedule** field on the integration or add a schedule under **Discovery & Integrations → Discovery schedules**. The worker skips a run when another job for the same integration is already active.

### Manual cluster entry

Clusters, nodes and workloads can also be created manually from **Inventory → Kubernetes**. A linked CMDB asset is created automatically unless an existing asset is selected. Manual records are adopted by discovery using stable identifiers where possible.

### Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `401` / `403` | Invalid or expired token, or missing RBAC binding |
| Certificate not trusted | Missing `caPem`, wrong DNS name, or expired certificate |
| Hostname cannot be resolved | The backend container has no DNS route to the API endpoint |
| No namespaces imported | Allowlist/exclusion filters exclude everything |
| Partial inventory | `maxObjects` cap reached |
| Test succeeds but sync fails | Token can read `/version` but lacks resource `list` permissions |

Full reference: [docs/kubernetes.md](docs/kubernetes.md).

---

## Local development

```bash
npm install
npm run infra:up                 # PostgreSQL + Redis on localhost (docker compose -f docker-compose.dev.yml)

cp backend/.env.example backend/.env   # if starting from scratch
npm run build:shared
npm run db:migrate               # applies Prisma migrations
npm run db:seed                  # reference data (+ demo when SEED_DEMO=true)
npm run bootstrap:admin          # requires ADMIN_EMAIL / ADMIN_PASSWORD

npm run dev                      # API :4000 + Vite :5173
```

Open <http://localhost:5173>. Vite proxies `/api` to the backend.

`docker-compose.dev.yml` uses the project name `infravault-dev` and fixed development-only credentials, so it can run alongside the production stack without sharing volumes, networks or secrets with `docker-compose.yml`.

### Verification

```bash
npm run typecheck                # shared + backend + frontend
npm run lint
npm test                         # backend Vitest (unit + integration) + frontend Vitest
npm run build                    # production builds

# End-to-end against a running stack (Playwright)
npx playwright install chromium
sudo npx playwright install-deps chromium   # once, on Linux hosts
E2E_EMAIL=admin@example.com E2E_PASSWORD='…' npm run test:e2e
```

Backend integration tests use a dedicated `infravault_test` database (see `backend/.env.test`). Create it once:

```bash
docker exec infravault-postgres-dev createdb -U infravault infravault_test
cd backend && DATABASE_URL="postgresql://infravault:infravault-dev-password@localhost:5432/infravault_test?schema=public" npx prisma migrate deploy
DATABASE_URL="postgresql://infravault:infravault-dev-password@localhost:5432/infravault_test?schema=public" SEED_DEMO=false npx tsx src/scripts/seed.ts
```

---

## Project layout

```
infravault/
├── backend/
│   ├── prisma/                 # schema + migrations
│   ├── src/
│   │   ├── api-docs/           # OpenAPI document
│   │   ├── config/             # validated environment
│   │   ├── lib/                # prisma, crypto, queue, ipam, audit…
│   │   ├── middleware/         # auth, RBAC, validation, rate limit, errors
│   │   ├── modules/            # auth, assets, applications, storage, network…
│   │   ├── scripts/            # seed, bootstrap admin
│   │   ├── worker/             # BullMQ worker entry point
│   │   ├── app.ts  server.ts
│   │   └── routes.ts
│   ├── tests/                  # unit + integration tests
│   └── Dockerfile
├── frontend/
│   ├── src/{components,features,lib,pages}
│   ├── nginx.conf
│   └── Dockerfile
├── packages/shared/            # Zod schemas, DTOs, permissions, enums
├── worker/Dockerfile           # discovery worker image
├── nginx/                      # edge reverse proxy configuration
├── scripts/                    # backup, restore, bootstrap, secrets, image transfer
├── docs/                       # deployment, user, authentication, integration, Kubernetes, troubleshooting
├── e2e/                        # Playwright critical-workflow tests
├── .github/workflows/          # CI checks
├── CONTRIBUTING.md
├── SECURITY.md
├── CHANGELOG.md
└── LICENSE
```

---

## Security model

- **Authentication** — access JWT (15 min) held in memory; refresh token in an `HttpOnly`, `SameSite=Strict` cookie, rotated on every use with family-wide re-use detection.
- **Passwords** — Argon2id (19 MiB, 2 iterations), 12+ character policy, forced change on bootstrap/reset.
- **RBAC** — module permissions for every inventory area, four seeded roles (Administrator, Engineer, Viewer, Auditor), enforced by middleware on every route.
- **Credentials** — integration secrets encrypted with AES-256-GCM using `ENCRYPTION_KEY`; never returned by the API or written to logs.
- **Auditing** — logins, RBAC changes, CRUD operations, imports and setting changes are recorded with actor, IP and change payload.
- **Hardening** — Helmet, CORS allowlist, Redis-backed rate limiting, login lockout, Prisma parameterised queries, upload type/size validation, non-root containers.

---

## Implementation status

| Phase | Scope | Status |
| --- | --- | --- |
| **Phase 1** | Foundation, schema, auth/RBAC, dashboard, assets, applications, storage, network, services/ports, import/export | ✅ Complete |
| **Phase 2** | Relationships/topology, documentation, maintenance, audit history, reporting | ✅ Complete and covered by Phase 2 integration tests |
| **Phase 3** | Discovery framework, Ansible/VMware execution, sync preview | ✅ Queue/worker, dry-run, field ownership, device_import, Ansible/AWX and VMware vSphere providers; vCenter, datacenters, clusters, hosts, VMs and datastores are asset-backed |
| **Phase 4** | Dell storage adapters, network integrations, scheduled discovery, notifications | ✅ PowerStore/Unity/PowerProtect adapters, SNMP/REST network discovery, BullMQ schedules, discovery notifications, stale/health reports and asset-backed storage pools/volumes |
| **Phase 5** | Performance, security testing, backup/restore validation, production docs | 🟡 Backups, restore, docs and container hardening in place |
| **Phase 6** | Enterprise authentication: Active Directory, TOTP MFA and recovery codes | ✅ LDAPS JIT login, AD group-role mapping, TOTP enrollment, login challenges and admin MFA reset |
| **Phase 7** | Kubernetes inventory and discovery | ✅ Read-only clusters, namespaces, nodes, workloads, pods, services, ingress and PV/PVC; service-account discovery, exports, reports and search |

Discovery execution is available for `device_import`, `ansible`, `vmware`, `storage_powerstore`, `storage_unity`, `storage_powerprotect`, `network` and `kubernetes`. VMware objects and storage systems/pools/volumes are registered as inventory assets automatically, with parent/child relationships. Kubernetes clusters, nodes and workloads are asset-backed; namespaces, pods, services, ingress and persistent storage remain module-only. Existing installations can run `npm run backfill:discovery-assets` once to link records discovered before this change. Provider adapters are covered by fixture/mock tests; live validation requires reachable vCenter, AWX/AAP, storage, network and Kubernetes API endpoints. See [docs/kubernetes.md](docs/kubernetes.md).

---

## Known dependency advisories

`npm audit --omit=dev` reports transitive advisories in tooling dependencies:

- `deepmerge-ts` via the Prisma CLI (`@prisma/config`) — stack exhaustion when merging recursive configuration graphs. Infra Inventory System does not merge untrusted Prisma configuration at runtime; a future Prisma upgrade resolves it.
- `uuid` via `exceljs` — buffer bounds issue in v3/v5/v6 UUID generation. ExcelJS uses v4 generation for worksheet IDs.
- `cross-spawn` — Windows-only command injection in an old transitive version. The affected package is not used at runtime on Linux.

These are tracked for a dependency upgrade. Run `npm audit` after upgrading and review the results before deploying.

## Documentation

- [Deployment guide](docs/deployment.md)
- [User guide](docs/user-guide.md)
- [Kubernetes discovery guide](docs/kubernetes.md)
- [Authentication guide](docs/authentication.md)
- [Integration guide](docs/integration-guide.md)
- [Engineering standards](docs/engineering-standards.md)
- [Troubleshooting](docs/troubleshooting.md)
- API reference: `/api/v1/docs` (Swagger UI)

---

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the
development setup and pull-request checklist. Security issues should follow
[SECURITY.md](SECURITY.md), not a public issue.

Release history is in [CHANGELOG.md](CHANGELOG.md).

---

## License

MIT — see [LICENSE](LICENSE).
