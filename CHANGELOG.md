# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Security

- Browser sessions are signed out after the configurable idle timeout (60
  minutes by default). Idle time is tracked in the browser and enforced again
  when a refresh token is rotated.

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
