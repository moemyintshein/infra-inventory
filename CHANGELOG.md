# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Tags for assets, applications, documents and services, with asset tag
  filtering and tag columns.
- Administrator-defined custom fields with typed values, per-asset-type scope,
  required fields and asset list columns.
- Saved asset views (private or shared), default views and a visible-column
  chooser persisted per browser.
- Bulk edit for status, environment, location, owner and tags.
- Asset lifecycle and commercial metadata (purchase, vendor, warranty,
  support, licences and end of life).
- Asset attachments with MIME and size validation, authenticated download and
  cleanup on deletion or retention purge.
- Data quality centre with completeness, expiry, stale-discovery and
  case-insensitive duplicate checks.
- Prometheus metrics for HTTP, queues, discovery and dependencies, plus an
  optional Prometheus/Grafana compose stack and alert rules.
- Configurable stale-asset threshold and an opt-in, audited retention purge
  with preview and typed confirmation.
- Encrypted, checksummed backups with optional rclone offsite copies and a
  `backup-verify.sh` restore check into a scratch database.

### Security

- Browser sessions are signed out after the configurable idle timeout (60
  minutes by default). Idle time is tracked in the browser and enforced again
  when a refresh token is rotated.
- `/metrics` is disabled unless `METRICS_TOKEN` is set and always returns 404
  through nginx.

## [1.0.0] - 2026-12-02

First public release.

### Added

- Asset inventory for servers, virtual machines, hypervisors, storage systems,
  network devices, applications, services, ports and web endpoints.
- VMware inventory and discovery for vCenter, datacenters, clusters, ESXi hosts,
  virtual machines and datastores.
- Kubernetes inventory and read-only discovery for clusters, namespaces, nodes,
  Deployments, StatefulSets, DaemonSets, pods, services, ingress, persistent
  volumes and persistent volume claims.
- Dell PowerStore, Unity and PowerProtect discovery adapters.
- SNMP/REST network discovery and device import.
- Ansible/AWX discovery integration.
- CMDB relationships with interactive topology and impact analysis.
- IP address management with CIDR validation and duplicate-assignment protection.
- Markdown documentation with version history, tags, asset links and attachments.
- Maintenance records, reports, CSV/XLSX exports and an import wizard.
- Active Directory LDAPS login with JIT provisioning and group-to-role mapping.
- TOTP MFA with one-time recovery codes and administrator reset.
- JWT access tokens, rotating refresh tokens, Argon2id passwords, RBAC, audit
  logs and Redis-backed rate limiting.
- Docker Compose production stack, non-root containers, health checks, backup
  and restore scripts, and air-gapped image transfer scripts.
- OpenAPI documentation and Swagger UI.

### Security

- Integration credentials are encrypted at rest with AES-256-GCM.
- Per-integration TLS policy with private CA support; TLS verification is on by
  default.
- Refresh tokens are stored hashed, rotated on use, and reused-token detection
  revokes the whole token family.
- Upload validation, path-traversal protection and escaped Markdown rendering.

### Known limitations

- Kubernetes lifecycle actions are intentionally not implemented; discovery is
  read-only.
- Jobs, CronJobs, custom resources and Kubernetes events are out of scope.
- Session idle timeout is documented but not yet enforced.
- Some transitive development-tool advisories remain; see the README.
