# User guide

Infra Inventory System is organised around a single inventory of **assets**, the business **applications** they support, and the **relationships** between them.

## Signing in

Use your local account email/password, or your Active Directory username and password when directory authentication is enabled.

If two-factor authentication is required, the sign-in page asks for a 6-digit authenticator code or a recovery code after your password is accepted. The session is not created until the second factor succeeds.

Local accounts are managed by an administrator. Accounts provisioned from Active Directory show **Managed by Active Directory** and cannot change their password here.

Failed sign-ins are rate-limited and recorded; repeated failures temporarily lock the account.

See [authentication.md](authentication.md) for AD setup, group-role mapping and MFA policy.

## Roles

| Role | Typical use |
| --- | --- |
| **Administrator** | Full access, including users, roles, integrations and system settings |
| **Infrastructure Engineer** | Manage inventory, relationships, documentation, maintenance, imports/exports and view discovery |
| **Viewer** | Read-only access to inventory, dashboards and reports |
| **Auditor** | Read-only inventory plus audit logs and exports |

Permissions are module-based (for example `asset:write`, `storage:delete`, `audit:read`). The sidebar and buttons hide actions you cannot perform; the API enforces the same rules.

## Dashboard

The dashboard is computed live from database records and can be filtered by environment, location, asset type and status. It shows:

- Asset counts by category
- Assets by environment, type and operating system
- Storage capacity and utilisation
- Discovery status
- Recently added/updated assets, recent discovery jobs and audit activity
- Assets requiring attention (maintenance, missing ownership, stale discovery)
- Upcoming maintenance and recently updated documentation

## Assets

**Infrastructure → Assets**, or the focused **Servers** / **Virtual Machines** views.

- Search by hostname, asset tag, asset code, asset category, serial number, IP address or owner.
- Filter by type, environment, location, status, archived state and tags.
- Sort columns, choose visible columns and page through records server-side.
- Save the current filters, sorting and column selection as a private or shared **view**. Mark one view as your default; shared views are visible to other users but only the owner can change them.
- Select rows for bulk edit (status, environment, location, owner or tags) plus archive, restore or delete (bulk delete requires `asset:delete`).
- Export the current filter as CSV or XLSX. Every Inventory page (Servers, Virtual Machines, VMware, Kubernetes, Storage, Network, Applications and Services & Ports) exposes the same export menu, and each tab exports only the active tab and filters.

Creating an asset requires a **hostname** and **asset type**. Duplicate detection uses the administrator-configured strategy (`assetTag`, `serialNumber`, `hostname` or asset tag/serial). A conflict message links to the existing record; restore it or change the identifier.

Each asset can also carry a free-text **Code** (for example `LCS`) and **Category** (for example `Line of Business`). Both are searchable in the Assets list, global search and the VMware Virtual Machines view, so searching `LCS` returns every VM or asset whose code or category contains it. Discovery never overwrites these fields.

**Tags** are cross-cutting labels that can be assigned to assets, applications, documents and services. Use them for ownership boundaries, compliance scope or migration waves, then filter the asset list by one tag. **Custom fields** are administrator-defined metadata scoped to all assets or one asset type. Supported types are text, long text, number, date, boolean, single/multi select, URL and email; a field can be required, searchable, and optionally shown as an asset list column.

Physical servers expose additional hardware fields (form factor, CPU sockets/threads, RAID controller, BIOS, out-of-band management, power state).

**Lifecycle and commercial metadata** captures vendor, purchase date/price/order, cost centre, warranty window, support contract and expiry, licence type and expiry, and end-of-life. Dates are used by the Data quality centre to warn about expiring coverage and assets past end of life.

### Asset detail

Fourteen tabs give a complete record:

1. **Overview** — identity, placement, ownership, tags, custom fields, source and timestamps
2. **Lifecycle** — commercial data, warranty, support, licences and end of life
3. **Hardware** — server, hypervisor, VM, storage or network detail
4. **Operating System** — OS catalogue link and version override
5. **Network** — interfaces and IP addresses
6. **Applications** — applications hosted on the asset and their roles
7. **Services** — installed services with runtime state
8. **Ports** — discovered listeners and documented firewall rules
9. **Storage** — pools/volumes, datastores or datastore capacity
10. **Relationships** — outgoing and incoming links, verified or inferred
11. **Documents** — linked knowledge base articles
12. **Attachments** — invoices, contracts, diagrams and other files
13. **Discovery History** — per-record synchronisation results
14. **Audit History** — who changed what, when and from which IP

Archive hides an asset from active inventory without deleting history. Delete is a soft delete and requires the delete permission. Attachments are limited by `MAX_UPLOAD_MB` and the allowed MIME list; deleting an attachment removes the stored file.

## Applications

Applications carry business and technical ownership, criticality, environment, URLs and status. Link multiple servers/VM assets with a role (`app`, `database`, `web`, `worker`…). Add dependencies between applications; circular dependencies are rejected. The detail page shows dependencies, dependents and published web endpoints.

## VMware

The VMware page covers vCenter endpoints, datacenters, clusters, ESXi hosts, virtual machines and datastores in six tabs.

**Manual entry.** Every object can be created from the UI — this works today without a discovery provider:

| Tab | Add with | Notes |
| --- | --- | --- |
| **vCenter** | *New vCenter* | Name (unique) and endpoint URL; connection state is recorded but not probed from here |
| **Datacenters** | *New datacenter* | Belongs to a vCenter; optional MoRef ID |
| **Clusters** | *New cluster* | Belongs to a datacenter; HA/DRS flags, CPU cores and memory |
| **ESXi Hosts** | *New ESXi host* | Choose **Create asset from hostname** or **Link existing asset** |
| **Virtual Machines** | *New virtual machine* | Asset link, host/cluster, guest OS, vCPU, memory, disks, power state, UUIDs and datastores |
| **Datastores** | *New datastore* | Capacity/used entered in GB; free space and utilisation are calculated |

Each ESXi host and VM is also an **asset**, so ownership, relationships, documentation, maintenance and audit history apply uniformly. When you create a host or VM you can either link an existing asset of the correct type or let Infra Inventory System create one from the hostname in the same transaction — an asset can never be linked to two VMware records.

Assets created earlier from the general asset form appear in an amber **"not registered"** panel on the Hosts and Virtual Machines tabs. Use *Register host* / *Link* to add VMware detail without duplicating the asset.

**Editing and deleting.** Use the row menu to edit or delete. Deleting a host or VM removes only the VMware record; the linked asset is retained unless you tick **Also delete the linked asset**. Deletion is blocked while dependencies exist (VMs on a host, hosts on a cluster, clusters in a datacenter, VMs on a datastore).

**Identifiers.** MoRef IDs are unique within their parent (vCenter/datacenter), and VM BIOS/instance UUIDs are globally unique — the same keys discovery uses, so manual records are adopted rather than duplicated during a future synchronisation.

**Discovery.** VMware synchronisation is available through the vSphere provider. Records created manually are adopted by MoRef / BIOS UUID / instance UUID instead of duplicated, and can also be maintained manually when no vCenter endpoint is available.

## Kubernetes

**Inventory → Kubernetes** is a read-only view of container orchestration inventory. Eight tabs cover clusters, namespaces, nodes, workloads (Deployments, StatefulSets and DaemonSets), pods, services, ingress and persistent storage (PersistentVolumes and PersistentVolumeClaims).

- **Asset-backed:** clusters, nodes and stable workloads. They appear in the CMDB, global search, relationships, dashboard and reports.
- **Module-only:** namespaces, pods, services, ingress, PVs and PVCs. They are tracked without flooding the asset register, and are replaced on each successful discovery run.

**Discovery.** Create a Kubernetes integration with the API server endpoint and a service-account token. TLS verification is on by default; supply a private CA in the integration config or, for lab clusters only, enable **Skip TLS certificate verification**. Discovery performs read-only `get`/`list` calls and never starts, stops, scales or deletes cluster resources. Namespace allow/exclusion lists, label selectors and an object cap are configurable.

**Manual entry.** Clusters, nodes and workloads can also be created and edited from the page. A linked asset is created automatically unless you link an existing one. Deleting a record can optionally retire its asset. See [kubernetes.md](kubernetes.md) for the full configuration and RBAC reference.

## Storage

Create storage systems with vendor, model, management IP, adapter type and capacity. A matching asset is created automatically so the system appears in global search and the CMDB. From the detail page:

- Record pools and volumes/LUNs, including provisioning type and host mappings.
- See capacity, used, free and utilisation with a 30-day history chart.
- Health is shown from the array's reported state when available; otherwise it is derived from utilisation: **Healthy** below 80%, **Warning** from 80% to 89.99%, and **Critical** from 90%.
- PowerProtect systems additionally track physical capacity.
- **Removing a storage system** hides it from the storage inventory and, by default, also archives the linked asset so it disappears from the asset register. Untick *Also remove the linked asset* if the asset is maintained independently. Pools, volumes and capacity history are retained for audit.

## Network

Four tabs:

- **Devices** — switches, routers, firewalls and load balancers (linked to assets)
- **VLANs** — VLAN ID, name and environment
- **Subnets** — CIDR blocks with automatic network/broadcast calculation and gateway validation
- **IP Addresses** — IPAM with assignment, release, subnet containment checks and duplicate detection scoped per subnet

Removing a device hides it from the network inventory and archives its linked asset by default (the same opt-out checkbox applies). VLANs, subnets and IP addresses are unaffected and must be removed separately.

Use the search and status filters to answer questions such as “which addresses are still available in 10.10.30.0/24?”.

## Services & Ports

- **Service catalogue** — normalised service definitions (name, vendor, version, type)
- **Installed services** — service-to-asset assignments with startup type, running state, process and discovery source
- **Ports** — TCP/UDP listeners; filter by port number to find every host using 443, or search service/process names such as `ssh`. Documented firewall rules are marked separately from discovered listeners.
- **Web services** — published HTTP endpoints linked to applications and assets

## Relationships & topology

Create directed relationships between assets: *Runs On, Hosted By, Depends On, Connected To, Uses Storage From, Communicates With, Owned By, Managed By, Backup Of*.

- Relationships are marked **verified** (maintained deliberately) or **inferred** (from discovery); inferred edges are dashed in the graph.
- Select a root asset and depth to focus the topology; click a node to run **impact analysis**.
- Impact analysis walks upstream and/or downstream and lists affected assets and business applications.

## Documentation

Create Markdown documents with a category, tags, environment and related asset. Saving creates a new version with an optional change note, so history is preserved. Attach supporting files (type and size validated) and download them later.

## Maintenance

Record preventive, corrective, emergency, inspection or upgrade work against an asset. Track planned start/end, performer, result and remarks, and attach evidence. Use the **Upcoming only** filter to see scheduled work; the dashboard highlights the next items.

## Discovery & integrations

The Discovery page shows synchronisation history with per-record results and error details. Integrations and encrypted credentials can be configured and connection-tested. Use **Preview** to run a dry-run diff without writing inventory, or **Run** to synchronise. Pending and running jobs can be cancelled.

Each integration has a **Skip TLS certificate verification** toggle for lab environments using self-signed certificates. It is scoped to that integration's discovery and connection-test requests only. Prefer installing the VMware VMCA root or another trusted CA in production.

`device_import`, `ansible`, `vmware`, `kubernetes`, Dell storage and network providers all execute through the same queue. VMware vCenters, datacenters, clusters, ESXi hosts, VMs, datastores, storage systems, pools and volumes are created as assets automatically, with parent/child relationships. Kubernetes clusters, nodes and workloads are asset-backed; namespaces, pods, services, ingress and persistent storage are module-only. Use **Preview** for a dry-run diff, **Run** to synchronise, and **Discovery schedules** to run on a cron cadence. Pending and running jobs can be cancelled. Provider adapters are covered by fixture/mock tests; live validation requires reachable infrastructure endpoints.

## Data quality

**Operations → Data quality** scores the active CMDB and drills into the affected assets. Checks cover missing owner, serial number, asset tag, location, environment and commercial data; expired or expiring warranty, support and licences; reached end of life; stale discovery; and case-insensitive duplicate serial numbers, asset tags or hostnames. Each card links to a filtered list and then to the asset detail page for correction.

## Reports and exports

Reports include full inventory, servers by environment/OS, VMware inventory, Kubernetes workloads and cluster capacity, storage capacity and utilisation, application inventory and server mapping, network and IP inventories, service/port inventory, assets without owners, stale discovery and maintenance history.

Preview any report in the browser, then use the **Export report** menu for CSV or XLSX. Inventory pages use the same export menu: Assets (including Servers and Virtual Machines), Storage, Network (devices, VLANs, subnets, IP addresses), Applications, Services & Ports (catalogue, installed services, ports, web services), every VMware tab and every Kubernetes tab all export their current filters as CSV or XLSX.

## Import

Administration → **Import**:

1. Choose the inventory type (server, storage, network, application, IP) and download the template.
2. Upload a CSV or XLSX file (maximum 5,000 rows).
3. Review the preview: valid rows, existing rows that will be updated, and row-level errors.
4. Choose **update existing** or **skip existing**, then commit.

Imports are transactional: if any row is invalid the commit is refused and nothing is written. Every import is recorded in the history with counts.

## Administration

- **Users** — create accounts, assign roles, enable/disable, reset passwords, delete. The last active administrator cannot be removed.
- **Roles** — inspect system roles; create custom roles from the permission catalogue. System roles are immutable.
- **Reference data** — asset types, environments, locations/racks and operating systems.
- **Tags** — create, recolour and delete tags; deletion removes every assignment.
- **Custom fields** — define typed metadata fields, scope them to an asset type, control required/list-column/search behaviour and reorder them. Field type and scope are locked once values exist.
- **Settings** — duplicate-detection strategy, discovery overwrite policy, retention and session idle timeout. Browser sessions are signed out after the configured number of idle minutes.
- **Audit log** — search by action, entity, actor or date; expand a row to inspect the change payload.
- **Import** — see above.

## Profile and security

Update your name, review your effective permissions, change your password, or sign out all sessions. Changing a password revokes every other session immediately.

## Global search

Press `⌘K` / `Ctrl+K` (or use the top bar) to search assets, IP addresses, applications, storage, network devices, services, ports and documents. Results are grouped and link directly to the record.
