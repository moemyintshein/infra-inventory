import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Background, Controls, ReactFlow, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { GitFork, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { humanize } from "@/lib/utils";
import { formToPayload } from "@/lib/forms";
import { PageHeader, SectionCard, StatusBadge } from "@/components/shared/common";
import { Button, Field, Input } from "@/components/ui/primitives";
import { Modal } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/select";
import { LoadingState } from "@/components/shared/states";

type AnyRecord = Record<string, unknown>;

interface TopologyNode {
  id: string;
  position: { x: number; y: number };
  data: { label: string; hostname: string; category: string; status: string; assetType: string; depth: number };
}

interface TopologyEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  data: { type: string; verified: boolean; confidence: number | null };
}

interface ImpactResponse {
  data: {
    asset: { id: string; hostname: string; displayName: string | null };
    assets: Array<{ id: string; hostname: string; displayName: string | null; status: string; assetType: string; depth: number }>;
    applications: Array<{ id: string; name: string; code: string; criticality: string; status: string; viaAsset: string }>;
    relationships: Array<{ id: string; source: string; target: string; type: string; verified: boolean }>;
  };
}

const CATEGORY_COLORS: Record<string, { border: string; background: string }> = {
  physical_server: { border: "#94a3b8", background: "#f8fafc" },
  virtual_machine: { border: "#60a5fa", background: "#eff6ff" },
  hypervisor: { border: "#a78bfa", background: "#f5f3ff" },
  vcenter: { border: "#818cf8", background: "#eef2ff" },
  datacenter: { border: "#94a3b8", background: "#f8fafc" },
  cluster: { border: "#c084fc", background: "#faf5ff" },
  datastore: { border: "#facc15", background: "#fefce8" },
  storage_system: { border: "#34d399", background: "#ecfdf5" },
  storage_pool: { border: "#2dd4bf", background: "#f0fdfa" },
  storage_volume: { border: "#5eead4", background: "#f0fdfa" },
  network_switch: { border: "#fbbf24", background: "#fffbeb" },
  firewall: { border: "#f87171", background: "#fef2f2" },
  router: { border: "#fbbf24", background: "#fffbeb" },
  load_balancer: { border: "#38bdf8", background: "#f0f9ff" },
  backup_appliance: { border: "#2dd4bf", background: "#f0fdfa" },
  kubernetes_cluster: { border: "#326ce5", background: "#eff6ff" },
  kubernetes_node: { border: "#60a5fa", background: "#eff6ff" },
  kubernetes_workload: { border: "#93c5fd", background: "#eff6ff" },
  other: { border: "#cbd5e1", background: "#ffffff" },
};

export function RelationshipsPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [rootAssetId, setRootAssetId] = useState(searchParams.get("asset") ?? "");
  const [depth, setDepth] = useState("4");
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [createModal, setCreateModal] = useState(false);
  const [direction, setDirection] = useState<"upstream" | "downstream" | "both">("both");
  const [error, setError] = useState<string | null>(null);

  const assets = useQuery({
    queryKey: ["assets", "lookup"],
    queryFn: () => api.get<{ data: Array<{ id: string; hostname: string; displayName: string | null; assetType: { name: string } }> }>("/assets/lookup"),
    staleTime: 60_000,
  });

  const topology = useQuery({
    queryKey: ["topology", rootAssetId, depth],
    queryFn: () =>
      api.get<{ data: { nodes: TopologyNode[]; edges: TopologyEdge[]; truncated: boolean } }>("/relationships/topology", {
        rootAssetId: rootAssetId || undefined,
        depth,
      }),
  });

  const relationships = useQuery({
    queryKey: ["relationships", rootAssetId],
    queryFn: () => api.get<{ data: AnyRecord[] }>("/relationships", { assetId: rootAssetId || undefined, limit: 500 }),
  });

  const focusId = selectedNode ?? rootAssetId;

  const impact = useQuery({
    queryKey: ["impact", focusId, direction],
    queryFn: () => api.get<ImpactResponse>(`/relationships/impact/${focusId}`, { direction, depth: 3 }),
    enabled: Boolean(focusId),
  });

  useEffect(() => {
    if (rootAssetId) {
      searchParams.set("asset", rootAssetId);
      setSearchParams(searchParams, { replace: true });
    } else {
      searchParams.delete("asset");
      setSearchParams(searchParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootAssetId]);

  const deleteRelationship = useMutation({
    mutationFn: (id: string) => api.delete(`/relationships/${id}`),
    onSuccess: async () => {
      toast.success("Relationship removed");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["topology"] }),
        queryClient.invalidateQueries({ queryKey: ["relationships"] }),
        queryClient.invalidateQueries({ queryKey: ["impact"] }),
      ]);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const nodes: Node[] = useMemo(
    () =>
      (topology.data?.data.nodes ?? []).map((node) => {
        const color = CATEGORY_COLORS[node.data.category] ?? CATEGORY_COLORS.other;
        return {
          id: node.id,
          position: node.position,
          data: {
            label: (
              <div className="text-left">
                <div className="text-[11px] font-semibold text-slate-900">{node.data.label}</div>
                <div className="text-[10px] text-slate-500">{node.data.assetType}</div>
                <div className="text-[9px] uppercase tracking-wide text-slate-400">{node.data.status.replace(/_/g, " ")}</div>
              </div>
            ),
          },
          style: {
            border: `1.5px solid ${node.id === focusId ? "#2563eb" : color.border}`,
            background: color.background,
            borderRadius: 10,
            padding: "8px 10px",
            width: 180,
            boxShadow: node.id === focusId ? "0 0 0 3px rgba(37,99,235,0.15)" : "0 1px 2px rgba(15,23,42,0.05)",
          },
        };
      }),
    [topology.data, focusId],
  );

  const edges: Edge[] = useMemo(
    () =>
      (topology.data?.data.edges ?? []).map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: humanize(edge.data.type),
        labelStyle: { fontSize: 9, fill: "#64748b" },
        labelBgStyle: { fill: "#ffffff", fillOpacity: 0.85 },
        style: { stroke: edge.data.verified ? "#94a3b8" : "#f59e0b", strokeDasharray: edge.data.verified ? undefined : "5 4", strokeWidth: 1.5 },
        animated: !edge.data.verified,
      })),
    [topology.data],
  );

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const payload = formToPayload(event.currentTarget);
    payload.verified = (event.currentTarget.elements.namedItem("verified") as HTMLInputElement)?.checked ?? false;
    try {
      await api.post("/relationships", payload);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["topology"] }),
        queryClient.invalidateQueries({ queryKey: ["relationships"] }),
      ]);
      toast.success("Relationship created");
      setCreateModal(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to create the relationship");
    }
  };

  return (
    <div>
      <PageHeader
        title="Relationships & Topology"
        description="Interactive CMDB graph with upstream/downstream impact analysis. Inferred relationships are marked separately."
        breadcrumbs={[{ label: "CMDB" }, { label: "Relationships" }]}
        actions={
          hasPermission("relationship:write") ? (
            <Button variant="primary" size="sm" onClick={() => setCreateModal(true)}>
              <Plus className="h-3.5 w-3.5" /> New relationship
            </Button>
          ) : null
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <NativeSelect value={rootAssetId} onChange={(event) => { setRootAssetId(event.target.value); setSelectedNode(null); }} className="h-8 w-auto min-w-[260px] text-xs">
          <option value="">Entire estate</option>
          {(assets.data?.data ?? []).map((asset) => (
            <option key={asset.id} value={asset.id}>{asset.hostname} — {asset.assetType.name}</option>
          ))}
        </NativeSelect>
        <NativeSelect value={depth} onChange={(event) => setDepth(event.target.value)} className="h-8 w-auto text-xs">
          {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>Depth {value}</option>)}
        </NativeSelect>
        {rootAssetId ? (
          <Button variant="ghost" size="xs" onClick={() => { setRootAssetId(""); setSelectedNode(null); }}>Clear focus</Button>
        ) : null}
        <span className="text-[11px] text-slate-400">
          {topology.data?.data.nodes.length ?? 0} nodes · {topology.data?.data.edges.length ?? 0} relationships
          {topology.data?.data.truncated ? " · graph truncated for performance" : ""}
        </span>
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
        <div className="surface h-[560px] overflow-hidden">
          {topology.isLoading ? (
            <LoadingState label="Loading topology…" />
          ) : nodes.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <GitFork className="h-6 w-6 text-slate-300" />
              <p className="text-sm font-medium text-slate-700">No relationships to display</p>
              <p className="max-w-sm text-xs text-slate-500">Create a relationship between two assets, or select a different root asset.</p>
            </div>
          ) : (
            <ReactFlow
              nodes={nodes}
              edges={edges}
              fitView
              minZoom={0.2}
              maxZoom={1.75}
              nodesDraggable
              nodesConnectable={false}
              onNodeClick={(_event, node) => setSelectedNode(node.id)}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={18} color="#e2e8f0" />
              <Controls showInteractive={false} />
            </ReactFlow>
          )}
        </div>

        <div className="space-y-4">
          {focusId ? (
            <SectionCard title="Impact analysis" description={impact.data ? `${impact.data.data.asset.displayName ?? impact.data.data.asset.hostname}` : "Select a node"}>
              <div className="mb-2 flex gap-1">
                {(["upstream", "downstream", "both"] as const).map((value) => (
                  <Button key={value} variant={direction === value ? "primary" : "outline"} size="xs" onClick={() => setDirection(value)}>
                    {humanize(value)}
                  </Button>
                ))}
              </div>
              {impact.isLoading ? (
                <p className="py-4 text-center text-xs text-slate-500">Analysing dependencies…</p>
              ) : impact.data ? (
                <>
                  <p className="text-[11px] text-slate-500">
                    {impact.data.data.assets.length} related asset(s), {impact.data.data.applications.length} affected application(s).
                  </p>
                  {impact.data.data.applications.length > 0 ? (
                    <div className="mt-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Affected applications</p>
                      <ul className="mt-1 space-y-1">
                        {impact.data.data.applications.map((application) => (
                          <li key={`${application.id}-${application.viaAsset}`} className="flex items-center justify-between gap-2">
                            <Link to={`/applications/${application.id}`} className="truncate text-xs text-brand-600 hover:underline">
                              {application.name}
                            </Link>
                            <StatusBadge status={application.criticality} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {impact.data.data.assets.length > 0 ? (
                    <div className="mt-2 max-h-56 overflow-y-auto">
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Related infrastructure</p>
                      <ul className="mt-1 space-y-1">
                        {impact.data.data.assets.map((asset) => (
                          <li key={asset.id} className="flex items-center justify-between gap-2">
                            <Link to={`/assets/${asset.id}`} className="truncate text-xs text-slate-700 hover:underline">
                              {asset.displayName ?? asset.hostname}
                            </Link>
                            <span className="shrink-0 text-[10px] text-slate-400">hop {asset.depth}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="py-4 text-center text-xs text-slate-500">No impact data available.</p>
              )}
            </SectionCard>
          ) : (
            <SectionCard title="Impact analysis" description="Pick a node in the graph to inspect dependencies">
              <p className="py-6 text-center text-xs text-slate-500">Click any node to see affected assets and applications.</p>
            </SectionCard>
          )}

          <SectionCard title="Relationship list" description={`${relationships.data?.data.length ?? 0} record(s)`}>
            <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto">
              {(relationships.data?.data ?? []).map((relationship) => {
                const source = relationship.sourceAsset as AnyRecord;
                const target = relationship.targetAsset as AnyRecord;
                return (
                  <li key={String(relationship.id)} className="flex items-start justify-between gap-2 py-1.5">
                    <div className="min-w-0 text-[11px]">
                      <p className="truncate text-slate-700">
                        <Link to={`/assets/${source.id}`} className="hover:underline">{String(source.hostname)}</Link>
                        <span className="mx-1 text-slate-400">{humanize(String(relationship.type)).toLowerCase()}</span>
                        <Link to={`/assets/${target.id}`} className="hover:underline">{String(target.hostname)}</Link>
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {relationship.verified ? "Verified" : "Inferred"} · {humanize(String(relationship.source))}
                      </p>
                    </div>
                    {hasPermission("relationship:delete") ? (
                      <Button variant="ghost" size="icon-sm" onClick={() => deleteRelationship.mutate(String(relationship.id))} aria-label="Delete relationship">
                        <Trash2 className="h-3 w-3 text-slate-400" />
                      </Button>
                    ) : null}
                  </li>
                );
              })}
              {(relationships.data?.data ?? []).length === 0 ? <li className="py-6 text-center text-xs text-slate-500">No relationships recorded.</li> : null}
            </ul>
          </SectionCard>
        </div>
      </div>

      <Modal open={createModal} onOpenChange={setCreateModal} title="New relationship" description="Relationships are directed: source → target using the selected type." footer={<><Button variant="outline" onClick={() => setCreateModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="relationship-form">Create relationship</Button></>}>
        <form id="relationship-form" onSubmit={(event) => void submit(event)} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <Field label="Source asset" required>
            <NativeSelect name="sourceAssetId" required defaultValue={rootAssetId}>
              <option value="" disabled>Select asset</option>
              {(assets.data?.data ?? []).map((asset) => <option key={asset.id} value={asset.id}>{asset.hostname} — {asset.assetType.name}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Relationship type" required>
            <NativeSelect name="type" defaultValue="runs_on">
              {["runs_on", "hosted_by", "depends_on", "connected_to", "uses_storage_from", "communicates_with", "owned_by", "managed_by", "backup_of"].map((value) => (
                <option key={value} value={value}>{humanize(value)}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Target asset" required>
            <NativeSelect name="targetAssetId" required defaultValue="">
              <option value="" disabled>Select asset</option>
              {(assets.data?.data ?? []).map((asset) => <option key={asset.id} value={asset.id}>{asset.hostname} — {asset.assetType.name}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Description"><Input name="description" placeholder="Why this relationship exists" /></Field>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" name="verified" value="true" defaultChecked className="h-3.5 w-3.5 rounded border-slate-300" /> Verified relationship
          </label>
        </form>
      </Modal>
    </div>
  );
}
