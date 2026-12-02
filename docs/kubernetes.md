# Kubernetes inventory

The Kubernetes module provides read-only inventory of one or more Kubernetes
clusters. It is populated by discovery and can also be edited manually for
cluster, node and workload records.

## Pages

**Inventory → Kubernetes** has the following tabs:

| Tab | Contents | Record type |
|---|---|---|
| Clusters | API endpoint, version, connection state and object counts | Asset-backed |
| Namespaces | Status, labels, workload and pod counts | Module-only |
| Nodes | Status, roles, kubelet, OS image, runtime, capacity, pod count | Asset-backed |
| Workloads | Deployments, StatefulSets and DaemonSets with replica health | Asset-backed |
| Pods | Phase, node, owner workload, restarts, IPs, CPU/memory requests | Module-only |
| Services | Type, ClusterIP, external IPs, ports | Module-only |
| Ingress | Class, hosts, TLS secrets | Module-only |
| Storage | PersistentVolumes and PersistentVolumeClaims | Module-only |

Each tab supports search, cluster/namespace filters, pagination and CSV/XLSX
export. Cluster, node and workload records link to CMDB assets and appear in
global search. Pods and other high-churn objects stay module-only so they do not
flood the asset register.

## Discovery setup

1. Create a read-only service account in each cluster.
2. Bind it to a `ClusterRole` with `get` and `list` on:
   - `nodes`, `namespaces`, `pods`, `services`, `persistentvolumes`, `persistentvolumeclaims`
   - `deployments`, `statefulsets`, `daemonsets` (`apps`)
   - `ingresses` (`networking.k8s.io`)
3. Create a long-lived token for the service account and copy it into an
   **integration credential** with type `token`.
4. Add a **Kubernetes** integration in **Discovery**:
   - Endpoint: `https://api.cluster.example.com:6443`
   - Credential: the token created above
   - Config (JSON): see below
5. Run **Preview** to validate connectivity, then **Run**.

Example `ClusterRole`:

```yaml
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: infravault-readonly
rules:
  - apiGroups: [""]
    resources: ["nodes", "namespaces", "pods", "services", "persistentvolumes", "persistentvolumeclaims"]
    verbs: ["get", "list"]
  - apiGroups: ["apps"]
    resources: ["deployments", "statefulsets", "daemonsets"]
    verbs: ["get", "list"]
  - apiGroups: ["networking.k8s.io"]
    resources: ["ingresses"]
    verbs: ["get", "list"]
```

Create a token secret for a service account:

```bash
kubectl -n kube-system create token infravault-readonly
```

## Integration config

```json
{
  "clusterName": "prod-cluster",
  "namespaceAllowlist": ["production", "platform"],
  "namespaceExclude": ["kube-system"],
  "includeSystemNamespaces": false,
  "labelSelector": "",
  "maxObjects": 5000,
  "caPem": "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----",
  "skipTlsVerify": false
}
```

| Key | Default | Description |
|---|---|---|
| `clusterName` | Integration name | Display name for the cluster |
| `namespaceAllowlist` | all | Only import these namespaces |
| `namespaceExclude` | none | Always skip these namespaces |
| `includeSystemNamespaces` | `true` | Include `kube-system`, `kube-public`, `kube-node-lease` |
| `labelSelector` | none | Kubernetes label selector applied to every list call |
| `maxObjects` | `5000` | Safety cap per resource type (maximum 20,000) |
| `caPem` | system trust | Private CA bundle for the API server certificate |
| `skipTlsVerify` | `false` | Lab-only TLS verification opt-out |

TLS verification is on by default. Prefer `caPem` over `skipTlsVerify`.

## Behaviour

- Node assets adopt an existing server/VM asset when the hostname matches.
- Node, workload and cluster assets use `source = kubernetes` and are linked to
  the discovery integration.
- Namespaces, pods, services, ingress and persistent storage are replaced on
  every successful run so removed objects disappear from inventory. The
  provider throws if any required list call fails, so a partial page never
  triggers stale deletes.
- Pods are linked to their node and owning workload where owner references or
  the ReplicaSet naming convention allow it.
- Discovery never sends lifecycle requests: no create, update, delete, scale,
  restart, exec or port-forward calls are made against the cluster.

## Permissions

| Role | Kubernetes permissions |
|---|---|
| Administrator | `kubernetes:read`, `kubernetes:write`, `kubernetes:delete` |
| Infrastructure Engineer | `kubernetes:read`, `kubernetes:write`, `kubernetes:delete` |
| Viewer | `kubernetes:read` |
| Auditor | `kubernetes:read` |

## Reports and exports

- Reports: **Kubernetes Workloads** and **Kubernetes Cluster Capacity**.
- Exports: clusters, nodes, workloads, pods, services, ingresses, persistent
  volumes and persistent volume claims.

## Limitations

- One Kubernetes integration per cluster.
- Metrics-server data (live CPU/memory usage) is not collected; only pod
  requests and limits are stored.
- Jobs, CronJobs, custom resources and events are out of scope.
- Lifecycle actions are intentionally not implemented.
