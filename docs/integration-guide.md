# Integration configuration guide

Infra Inventory System integrates with external infrastructure through **integrations**, **encrypted credentials** and **discovery providers**.

## Current capabilities

| Capability | Status |
| --- | --- |
| Integration records (name, type, endpoint, schedule, credential) | ✅ Available |
| AES-256-GCM credential storage and rotation | ✅ Available |
| Connection testing (bounded HTTP probe with auth) | ✅ Available |
| Discovery job history and per-record results | ✅ Available |
| Discovery execution — `device_import` JSON records | ✅ Available |
| Discovery execution — Ansible/AWX job templates | ✅ Available |
| Discovery execution — VMware vSphere | ✅ Available (fixture-tested; live vCenter validation required) |
| Discovery execution — Kubernetes | ✅ Available (read-only service-account token; fixture-tested) |
| Discovery execution — Dell PowerStore, Unity, PowerProtect | ✅ Available (configurable REST adapters) |
| Discovery execution — network devices over SNMP or REST | ✅ Available |
| Dry-run preview, cancellation, stale flagging, field ownership | ✅ Available |
| Scheduled discovery | ✅ BullMQ cron schedulers with enable/disable and next-run tracking |
| Integration inventory summary | ✅ `GET /api/v1/integrations/{id}/inventory-summary` with vCenter/storage/network counts |

Discovery runs are queued through Redis/BullMQ and executed by the worker. The API rejects unsupported provider types with a clear `422` instead of pretending a synchronisation happened.

## Security model

- Credentials are encrypted before storage using `ENCRYPTION_KEY` (AES-256-GCM).
- The API only ever returns credential metadata (`name`, `username`, `secretType`, rotation date) — never the secret.
- Logs redact `authorization`, `cookie`, `password`, `secret`, `token` and credential fields.
- Connection tests do not echo the credential and use an 8-second timeout.
- Only users with `integration:write` can create, edit or test integrations.
- Integration endpoints are operator-controlled. Restrict outbound egress from the backend network to the systems you actually integrate with.

Changing `ENCRYPTION_KEY` makes existing credentials undecryptable. Back up the key with your database backups.

## Creating a credential

1. Sign in as an administrator or engineer with integration permissions.
2. **Discovery & Integrations → Credential**.
3. Provide a descriptive name (`vcenter-prod-svc`), optional username, secret type (`password`, `token`, `ssh_key`) and the secret.
4. Save. The response confirms the secret is stored but omits it.

Rotating a secret: edit the credential and submit a new secret. `rotatedAt` and the key version are updated; integrations referencing it pick up the new value on the next use.

## Creating an integration

| Field | Notes |
| --- | --- |
| Name | Unique across active integrations |
| Type | `vmware`, `ansible`, `storage_powerstore`, `storage_unity`, `storage_powerprotect`, `network`, `kubernetes`, `device_import` |
| Endpoint | Base URL, e.g. `https://vcenter.example.com` (no path) |
| Vendor | Optional label |
| Schedule | Cron expression; use the Schedules section for executed schedules |
| Credential | Attach a stored credential |

### Asset-backed discovery

VMware and storage discovery create central inventory assets, not only module rows:

| Discovered object | Asset type |
| --- | --- |
| vCenter | `vcenter` |
| Datacenter | `datacenter` |
| VMware cluster | `cluster` |
| ESXi host | `hypervisor` |
| VM | `virtual_machine` |
| Datastore | `datastore` |
| Storage system | `storage_system` |
| Storage pool | `storage_pool` |
| Storage volume | `storage_volume` |
| Kubernetes cluster | `kubernetes_cluster` |
| Kubernetes node | `kubernetes_node` |
| Kubernetes workload | `kubernetes_workload` |

Relationships are created automatically (`managed_by`, `hosted_by`, `runs_on`, `connected_to`, `uses_storage_from`). Assets use `sourceRef` + `discoveryIntegrationId` for idempotent matching.

For records discovered before this change, run the one-time backfill:

```bash
npm run backfill:discovery-assets
# or inside the stack
docker compose exec backend node dist/scripts/backfill-discovery-assets.js
```

### Synchronisation timestamps

A successful non-dry-run discovery updates `Integration.lastSyncAt` and marks `connectionStatus = connected`. A dry run only updates `lastTestedAt`, because no inventory was written. A provider failure marks `connectionStatus = failed`.

`GET /api/v1/integrations/{id}/inventory-summary` combines the integration settings with discovered asset, VMware, storage and network counts, plus the latest discovery job. The Discovery page exposes the same data through the **Summary** button.

### Connection test semantics

`POST /api/v1/integrations/{id}/test` performs a bounded, read-only probe:

- **VMware** → `POST {endpoint}/api/session` with HTTP Basic. A 2xx response means vCenter authenticated the account; the probe then deletes the session. A `token` credential is treated as an existing `vmware-api-session-id` and checked with `GET /api/session`.
- **Ansible/AWX** → `GET {endpoint}/api/v2/ping/`
- **Others** → `GET` the configured endpoint

For non-VMware types, authentication uses the credential: `Bearer` for `token`, HTTP Basic for `username`/`password`. A response below HTTP 500 that is not 401/403 is treated as reachable; 401/403 reports “authentication rejected”. The result, latency and timestamp are stored on the integration.

For VMware a successful test means vCenter **authenticated the account**, not just that the endpoint is reachable.

## Network requirements

- Backend/worker containers need **outbound HTTPS** to vCenter, AWX/Ansible Automation Platform and storage management interfaces (typically 443).
- No inbound ports are required for integrations.
- If the target uses a private CA, add the CA to the container trust store (`/usr/local/share/ca-certificates` + `update-ca-certificates`) in a derived image.
- Database and Redis remain private; only nginx is published.

## Provider roadmap

### Ansible/AWX (available)

Configuration:

| Field | Notes |
| --- | --- |
| `endpoint` | AWX or Ansible Automation Platform base URL, e.g. `https://awx.example.com` |
| `credential` | A token credential (`Bearer`) or username/password (`Basic`) |
| `config.jobTemplateId` | **Required.** AWX job template to launch |
| `config.inventoryId` | Optional AWX inventory override |
| `config.limit` | Optional host limit |
| `config.timeoutSeconds` | Default `900` |
| `config.pollIntervalSeconds` | Default `5` |

The provider launches the template by ID — **no arbitrary shell execution**. The playbook must print a JSON fact document to stdout. The last JSON object/array in stdout is parsed, so a surrounding AWX banner is tolerated.

```json
{
  "hosts": [
    {
      "externalId": "srv-01",
      "hostname": "srv-01.example.com",
      "assetTypeSlug": "physical_server",
      "fields": {
        "serialNumber": "ABC123",
        "manufacturer": "Dell",
        "model": "PowerEdge R760",
        "managementIp": "192.0.2.10",
        "environmentName": "Production",
        "cpuCores": 32,
        "memoryMb": 131072
      },
      "operatingSystem": { "name": "Ubuntu Linux", "version": "24.04", "family": "linux" },
      "serverDetail": { "formFactor": "2U", "cpuSockets": 2, "biosVersion": "2.1.0" },
      "interfaces": [{ "name": "eth0", "macAddress": "aa:bb:cc:dd:ee:01", "ipAddress": "192.0.2.10", "status": "up" }],
      "ipAddresses": [{ "address": "192.0.2.10", "hostname": "srv-01.example.com", "interfaceName": "eth0" }],
      "services": [{ "name": "nginx", "version": "1.26", "startupType": "automatic", "runningStatus": "running" }],
      "ports": [{ "portNumber": 443, "protocol": "tcp", "listeningStatus": "listening", "processName": "nginx" }]
    }
  ]
}
```

Linux and Windows facts use the same normalisation pipeline. Field-level provenance prevents overwriting manually curated values unless `discovery.allowOverwriteManualFields` is enabled. Cancelling a job asks AWX to cancel the running template.

### Device import (available)

`device_import` accepts the same normalised host records in `config.hosts`. It is useful for testing the pipeline or for environments that already export JSON from another inventory tool:

```json
{
  "hosts": [
    { "hostname": "srv-01.example.com", "assetTypeSlug": "physical_server", "fields": { "serialNumber": "ABC123" } }
  ]
}
```

### VMware vSphere (available)

Configuration:

| Field | Notes |
| --- | --- |
| `endpoint` | vCenter DNS name, e.g. `https://vcenter.example.com` |
| `credential` | Read-only service account (username/password or an existing session token) |
| `config.environmentName` | Optional environment applied to discovered assets |
| `config.includeDatastores` | Default `true` |
| `config.includeGuestIdentity` | Default `true`; enriches VM hostname/IP when VMware Tools is running |
| `config.includeGuestDiskUsage` | Default `true`; reads guest disk usage when VMware Tools is running |
| `config.fetchVmDetails` | Default `true`; fetches per-VM detail (cluster, host, UUIDs, disks) |
| `config.fetchHostHardware` | Default `true`; reads ESXi CPU cores, memory, CPU model and firmware from the vim (SOAP) API |
| `config.skipTlsVerify` | Default `false`; skips certificate verification for this integration only. Lab use only |

The provider opens a vCenter session, discovers datacenters, clusters, ESXi hosts, VMs and datastores, and populates the existing VMware tables as well as linked assets. Matching keys are MoRef ID, BIOS UUID and instance UUID.

> The vSphere **REST** API only returns `host`, `name`, `connection_state` and `power_state` for an ESXi host. CPU cores, memory, CPU model, version and build are read from the vim (SOAP) endpoint at `/sdk` using `RetrievePropertiesEx`. If SOAP is unavailable (for example a token-only credential or a restricted account), discovery still succeeds and those fields are left unchanged.

#### Connectivity requirements

- Use the vCenter **DNS name** in the integration endpoint. The VMCA-issued certificate contains the DNS name in its SAN, not the IP address.
- The container must resolve that name. Docker's embedded DNS does not use the host's `/etc/hosts`; set `VCENTER_HOSTNAME` / `VCENTER_IP` in `.env` (mapped through `extra_hosts`) or add an internal DNS record.
- Trust the VMware VMCA root. Download it from vCenter and mount it into the backend and worker:

  ```bash
  curl -k https://<vcenter>/certs/download.zip -o /tmp/vc-certs.zip
  unzip -o /tmp/vc-certs.zip -d /tmp/vc-certs
  cp /tmp/vc-certs/certs/lin/*.0 certs/vmca-root.crt
  ```

  Compose mounts it at `/etc/ssl/certs/vmca-root.crt` and sets `NODE_EXTRA_CA_CERTS`. Recreate `backend` and `worker` after installing the file.
- If the certificate cannot be trusted, enable **Skip TLS certificate verification** on that integration in Discovery, or set `"skipTlsVerify": true` in its config JSON. This applies only to that integration's REST, SOAP, list and connection-test requests; other integrations and outbound requests keep normal verification. Prefer the VMCA root for production.
- A dedicated **read-only** service account is sufficient; administrator privileges are not required. The `System.View` privilege is enough to read host hardware totals over `/sdk`.
- The backend and worker containers must be able to reach the vCenter `/sdk` endpoint in addition to `/api`.

#### Behaviour

- vCenter REST session with a dedicated read-only service account.
- Objects: datacenters, clusters, ESXi hosts, VMs, datastores and VM-datastore links.
- Matching keys: MoRef ID, VM BIOS UUID and instance UUID (prevents duplicates across renames).
- Dry-run mode returns a preview diff before any write.
- Per-object transactional upserts; partial failures mark the job `partially_completed` with error details.

### Dell storage adapters (available)

All three storage types use a modular HTTP adapter with vendor presets:

| Type | Default system path | Default pools path | Default volumes path |
| --- | --- | --- | --- |
| `storage_powerstore` | `/api/rest/appliance?select=*` | `/api/rest/pool?select=*` | `/api/rest/volume?select=id,name,size,logical_used` |
| `storage_unity` | `/api/types/basicSystemInfo/instances` | `/api/types/pool/instances?fields=id,name,sizeTotal,sizeUsed,sizeFree` | `/api/types/storageResource/instances?fields=id,name,sizeTotal,sizeUsed` |
| `storage_powerprotect` | `/api/v1/dd-systems` | `/api/v1/storage-units` | `/api/v1/storage-units` |

Paths are overridable with `config.paths`. Use the storage **management base URL** as the endpoint, for example `https://storage.example.com`. Full API URLs such as `https://storage.example.com/api/rest/volume` are normalised to the base automatically.

Authentication is HTTP Basic by default. The credential needs read access to the resources being discovered. Restricted PowerStore monitoring accounts may be allowed to read appliance/volume resources but denied on pool/storage-system resources; pool failures are ignored and system capacity is derived from the visible volumes. Set `config.authMode: "token"` to use a token; for PowerStore the secret is sent as `DELL-EMC-TOKEN`, for other adapters as a Bearer token.

PowerStore discovery uses the appliance and volume resources by default because restricted monitoring accounts often cannot read `/storage_systems` or `/pool`. System capacity is derived from visible volumes when pool/capacity resources are unavailable.

For Unity, the provider sends `X-EMC-REST-CLIENT: true`, follows same-origin CAS redirects and keeps the resulting session cookies. The REST API must still accept basic authentication for the configured account. If Unity redirects API calls to `/cas/login`, the request was treated as unauthenticated — use a local account with REST API access, or provide `config.inventory` instead. For testing or offline inventory, provide `config.inventory` as a JSON document:

```json
{
  "systems": [
    {
      "id": "system-1",
      "name": "PowerStore 5000T",
      "serialNumber": "PS-001",
      "managementIp": "192.0.2.60",
      "totalBytes": 1000,
      "usedBytes": 400,
      "pools": [{ "name": "Pool-1", "totalBytes": 1000, "usedBytes": 400 }],
      "volumes": [{ "name": "Vol-1", "poolName": "Pool-1", "capacityBytes": 500, "lunId": "1" }]
    }
  ]
}
```

Discovery upserts systems, pools, volumes, host mappings and capacity snapshots, and links each system to its inventory asset.

### Network devices (available)

The `network` provider supports two modes, selected by `config.protocol`:

**SNMP (`protocol: "snmp"`)**

- `config.targets` — list of IP addresses or hostnames.
- `config.port` — default `161`.
- `config.deviceRole` — `switch`, `router`, `firewall`, `load_balancer` or `other`.
- SNMP v2c uses the credential secret as the community string.
- SNMP v3 uses `config.v3` (`securityLevel`, `authProtocol`, `privProtocol`); store `{ "authKey": "...", "privKey": "..." }` as the credential secret.
- Collects system identity, interfaces, MAC addresses, interface status/speed, IP addresses and VLAN names using standard MIB-II and Q-BRIDGE MIBs.

**REST (`protocol: "rest"`)**

- `config.devicesPath` — default `/api/devices`.
- Authentication is Basic by default; set `config.authMode: "token"` for Bearer.
- Expects an array (or `{ "devices": [] }`) of device objects with `hostname`, `managementIp`, `vendor`, `model`, `serialNumber`, `interfaces` and `vlans`.
- Static test/offline inventories can be supplied through `config.inventory`.

Discovery upserts the network device, interfaces, VLANs and IP assignments, and links the device to its inventory asset.

### Scheduled discovery (available)

Schedules are managed from **Discovery & Integrations → Discovery schedules** or through `/api/v1/discovery/schedules`.

- Cron expressions and IANA timezones are validated by the shared schema.
- Schedules are registered as BullMQ job schedulers and re-synchronised when the worker starts.
- Disabling a schedule removes it from the queue; enabling it restores the next run.
- A scheduled run creates a normal discovery job, skips if another job for the integration is already active, and updates `lastRunAt` / `nextRunAt`.
- Completion, partial failure and cancellation create notifications.

```bash
curl -X POST https://localhost/api/v1/discovery/schedules \
  -H "authorization: Bearer $TOKEN" \
  -H "content-type: application/json" \
  -d '{"integrationId":"<uuid>","cronExpression":"0 2 * * *","timezone":"UTC","isEnabled":true}'
```

## Kubernetes

Kubernetes discovery uses the API server endpoint and a service-account token. It is read-only: the provider only calls `get` and `list` and never starts, stops, scales or deletes cluster objects.

```json
{
  "clusterName": "prod-cluster",
  "namespaceAllowlist": ["production"],
  "namespaceExclude": ["kube-system"],
  "maxObjects": 5000,
  "caPem": "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----"
}
```

TLS verification is enabled by default. Use `caPem` for a private CA; `skipTlsVerify` is a lab-only opt-out scoped to that integration. See [kubernetes.md](kubernetes.md) for the required RBAC and the object model.

## Discovery safety rules

These rules are enforced by the discovery processor:

1. **Dry-run first** — preview created/updated/skipped counts and field-level diffs.
2. **Never delete automatically** — an asset missing from a sync is marked stale, not removed.
3. **Source attribution** — every record carries `source` and `lastDiscoveredAt`.
4. **Manual wins by default** — automated discovery cannot overwrite manually managed fields unless explicitly authorised.
5. **Idempotent matching** — stable external IDs and configured uniqueness rules prevent duplicates.
6. **Transactional writes** — a failed object does not leave half-written relationships.
7. **Full audit trail** — each change is recorded with the job ID and actor (`system` for scheduled runs).

## Import as an integration bridge

CSV/XLSX import remains available for any inventory module and is a useful bulk-ingestion path alongside discovery. Imported assets carry `source = import`, so a later discovery run can distinguish their provenance.
