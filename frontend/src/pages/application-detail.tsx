import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Link2, Plus, Server, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type ListResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime, humanize } from "@/lib/utils";
import { payloadWithBooleans } from "@/lib/forms";
import { DetailGrid, DetailRow, PageHeader, SectionCard, StatusBadge } from "@/components/shared/common";
import { LoadingState } from "@/components/shared/states";
import { Button, Field, Input } from "@/components/ui/primitives";
import { Modal } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/select";
import { EntityTagsCard } from "@/features/assets/asset-tags";
import type { ReferenceItem, Tag } from "@/lib/types";

type AnyRecord = Record<string, unknown>;

interface ApplicationDetail {
  id: string;
  name: string;
  code: string;
  description: string | null;
  category: string | null;
  criticality: string;
  status: string;
  environment: { id: string; name: string } | null;
  businessOwner: string | null;
  technicalOwner: string | null;
  ownerEmail: string | null;
  ownerPhone: string | null;
  productionUrl: string | null;
  uatUrl: string | null;
  sitUrl: string | null;
  createdAt: string;
  updatedAt: string;
  servers: AnyRecord[];
  urls: AnyRecord[];
  dependencies: AnyRecord[];
  dependents: AnyRecord[];
  webServices: AnyRecord[];
  tags?: Tag[];
}

export function ApplicationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const [serverModal, setServerModal] = useState(false);
  const [dependencyModal, setDependencyModal] = useState(false);
  const [urlModal, setUrlModal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const application = useQuery({
    queryKey: ["application", id],
    queryFn: () => api.get<{ data: ApplicationDetail }>(`/applications/${id}`),
    enabled: Boolean(id),
  });

  const environments = useQuery({
    queryKey: ["reference", "environments"],
    queryFn: () => api.get<{ data: ReferenceItem[] }>("/reference/environments"),
    staleTime: 5 * 60_000,
  });

  const assets = useQuery({
    queryKey: ["assets", "lookup"],
    queryFn: () => api.get<{ data: Array<{ id: string; hostname: string; displayName: string | null; assetType: { name: string } }> }>("/assets/lookup"),
    enabled: serverModal,
  });

  const allApplications = useQuery({
    queryKey: ["applications", "lookup"],
    queryFn: () => api.get<ListResponse<ApplicationDetail>>("/applications", { pageSize: 200 }),
    enabled: dependencyModal,
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["application", id] });
    await queryClient.invalidateQueries({ queryKey: ["applications"] });
  };

  const removeLink = useMutation({
    mutationFn: (linkId: string) => api.delete(`/applications/${id}/servers/${linkId}`),
    onSuccess: async () => { toast.success("Server unlinked"); await refresh(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const removeDependency = useMutation({
    mutationFn: (dependencyId: string) => api.delete(`/applications/${id}/dependencies/${dependencyId}`),
    onSuccess: async () => { toast.success("Dependency removed"); await refresh(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const removeUrl = useMutation({
    mutationFn: (urlId: string) => api.delete(`/applications/${id}/urls/${urlId}`),
    onSuccess: async () => { toast.success("URL removed"); await refresh(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const submit = async (
    event: React.FormEvent<HTMLFormElement>,
    endpoint: string,
    booleanFields: string[] = [],
  ) => {
    event.preventDefault();
    setError(null);
    try {
      await api.post(endpoint, payloadWithBooleans(event.currentTarget, booleanFields));
      await refresh();
      setServerModal(false);
      setDependencyModal(false);
      setUrlModal(false);
      toast.success("Application updated");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to update the application");
    }
  };

  if (application.isLoading) return <LoadingState label="Loading application…" />;
  if (application.isError || !application.data) {
    return <div className="surface p-8 text-center text-sm text-slate-600">Application not found.</div>;
  }

  const app = application.data.data;

  return (
    <div>
      <PageHeader
        title={app.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-slate-500">{app.code}</span>
            <StatusBadge status={app.status} />
            <StatusBadge status={app.criticality} label={`${humanize(app.criticality)} criticality`} />
            {app.environment ? <span className="text-xs text-slate-500">{app.environment.name}</span> : null}
          </span>
        }
        breadcrumbs={[{ label: "Applications", href: "/applications" }, { label: app.code }]}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => navigate(`/relationships?asset=${app.servers[0]?.assetId ?? ""}`)}>
              <Link2 className="h-3.5 w-3.5" /> Topology
            </Button>
            {hasPermission("application:write") ? (
              <Button variant="primary" size="sm" onClick={() => setServerModal(true)}>
                <Plus className="h-3.5 w-3.5" /> Link server
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="Application information" className="lg:col-span-2" contentClassName="px-4 py-2">
          <DetailGrid>
            <DetailRow label="Application name" value={app.name} />
            <DetailRow label="Code" value={<span className="font-mono text-xs">{app.code}</span>} />
            <DetailRow label="Category" value={app.category ?? "—"} />
            <DetailRow label="Environment" value={app.environment?.name ?? "—"} />
            <DetailRow label="Criticality" value={<StatusBadge status={app.criticality} />} />
            <DetailRow label="Business owner" value={app.businessOwner ?? "—"} />
            <DetailRow label="Technical owner" value={app.technicalOwner ?? "—"} />
            <DetailRow label="Owner email" value={app.ownerEmail ?? "—"} />
            <DetailRow label="Owner phone" value={app.ownerPhone ?? "—"} />
            <DetailRow label="Production URL" value={app.productionUrl ? <a className="text-brand-600 hover:underline" href={app.productionUrl} target="_blank" rel="noreferrer">{app.productionUrl}</a> : "—"} />
            <DetailRow label="UAT URL" value={app.uatUrl ?? "—"} />
            <DetailRow label="SIT URL" value={app.sitUrl ?? "—"} />
            <DetailRow label="Created" value={formatDateTime(app.createdAt)} />
            <DetailRow label="Updated" value={formatDateTime(app.updatedAt)} />
          </DetailGrid>
        </SectionCard>

        <div className="space-y-4">
          <SectionCard title="Description">
            <p className="whitespace-pre-wrap text-xs leading-5 text-slate-600">{app.description || "No description recorded."}</p>
          </SectionCard>
          <SectionCard title="Summary">
            <div className="grid grid-cols-2 gap-2 text-xs">
              {[
                ["Servers", app.servers.length],
                ["Dependencies", app.dependencies.length],
                ["Dependents", app.dependents.length],
                ["Web services", app.webServices.length],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg border border-slate-200 px-2.5 py-2">
                  <p className="text-[10px] uppercase tracking-wide text-slate-400">{label}</p>
                  <p className="text-sm font-semibold text-slate-900">{String(value)}</p>
                </div>
              ))}
            </div>
          </SectionCard>
          <EntityTagsCard
            entityType="application"
            entityId={app.id}
            assigned={app.tags ?? []}
            canEdit={hasPermission("application:write")}
            invalidateKeys={[["application", app.id], ["applications"]]}
          />
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <SectionCard
          title="Infrastructure"
          description="Servers and virtual machines hosting this application"
          actions={hasPermission("application:write") ? <Button variant="outline" size="xs" onClick={() => setServerModal(true)}><Plus className="h-3 w-3" /> Link</Button> : null}
        >
          <ul className="divide-y divide-slate-100">
            {app.servers.map((link) => {
              const asset = link.asset as AnyRecord;
              return (
                <li key={String(link.id)} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <Link to={`/assets/${asset.id}`} className="flex items-center gap-1.5 text-xs font-medium text-slate-800 hover:text-brand-600 hover:underline">
                      <Server className="h-3 w-3 text-slate-400" /> {String(asset.displayName ?? asset.hostname)}
                    </Link>
                    <p className="text-[11px] text-slate-400">
                      {String(asset.hostname)} · {String(link.role)} · {String((asset.assetType as AnyRecord)?.name ?? "")}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <StatusBadge status={String(asset.status)} />
                    {hasPermission("application:write") ? (
                      <Button variant="ghost" size="icon-sm" onClick={() => removeLink.mutate(String(link.id))} aria-label="Unlink server">
                        <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
            {app.servers.length === 0 ? <li className="py-6 text-center text-xs text-slate-500">No servers linked yet.</li> : null}
          </ul>
        </SectionCard>

        <SectionCard
          title="Dependencies"
          description="Applications this service depends on"
          actions={hasPermission("application:write") ? <Button variant="outline" size="xs" onClick={() => setDependencyModal(true)}><Plus className="h-3 w-3" /> Add</Button> : null}
        >
          <ul className="divide-y divide-slate-100">
            {app.dependencies.map((dependency) => {
              const target = dependency.dependsOn as AnyRecord;
              return (
                <li key={String(dependency.id)} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <Link to={`/applications/${target.id}`} className="text-xs font-medium text-slate-800 hover:underline">
                      {String(target.name)} <span className="font-mono text-[10px] text-slate-400">{String(target.code)}</span>
                    </Link>
                    <p className="text-[11px] text-slate-400">{humanize(String(dependency.dependencyType))} · {humanize(String(dependency.criticality))}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <StatusBadge status={dependency.verified ? "verified" : "inferred"} />
                    {hasPermission("application:write") ? (
                      <Button variant="ghost" size="icon-sm" onClick={() => removeDependency.mutate(String(dependency.id))} aria-label="Remove dependency">
                        <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
            {app.dependencies.length === 0 ? <li className="py-6 text-center text-xs text-slate-500">No dependencies recorded.</li> : null}
          </ul>
          {app.dependents.length > 0 ? (
            <div className="mt-3 border-t border-slate-100 pt-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Depended on by</p>
              <ul className="mt-1 space-y-1">
                {app.dependents.map((dependency) => {
                  const source = dependency.application as AnyRecord;
                  return (
                    <li key={String(dependency.id)} className="text-xs text-slate-600">
                      <Link to={`/applications/${source.id}`} className="hover:underline">{String(source.name)}</Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </SectionCard>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <SectionCard
          title="Endpoints"
          description="Registered URLs for this application"
          actions={hasPermission("application:write") ? <Button variant="outline" size="xs" onClick={() => setUrlModal(true)}><Plus className="h-3 w-3" /> Add URL</Button> : null}
        >
          <ul className="divide-y divide-slate-100">
            {app.urls.map((url) => (
              <li key={String(url.id)} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-slate-800">{String(url.label ?? url.type)}</p>
                  <a href={String(url.url)} target="_blank" rel="noreferrer" className="flex items-center gap-1 truncate text-[11px] text-brand-600 hover:underline">
                    {String(url.url)} <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                </div>
                <div className="flex items-center gap-1">
                  {url.isPrimary ? <StatusBadge status="active" label="Primary" /> : null}
                  {hasPermission("application:write") ? (
                    <Button variant="ghost" size="icon-sm" onClick={() => removeUrl.mutate(String(url.id))} aria-label="Remove URL">
                      <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
            {app.urls.length === 0 ? <li className="py-6 text-center text-xs text-slate-500">No URLs registered.</li> : null}
          </ul>
        </SectionCard>

        <SectionCard title="Web services" description="HTTP endpoints published by this application">
          <ul className="divide-y divide-slate-100">
            {app.webServices.map((service) => (
              <li key={String(service.id)} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-slate-800">{String(service.name)}</p>
                  <p className="truncate text-[11px] text-slate-400">{String(service.protocol)}://{String(service.url).replace(/^https?:\/\//, "")}</p>
                </div>
                <StatusBadge status={String(service.status)} />
              </li>
            ))}
            {app.webServices.length === 0 ? <li className="py-6 text-center text-xs text-slate-500">No web services registered.</li> : null}
          </ul>
        </SectionCard>
      </div>

      <Modal open={serverModal} onOpenChange={setServerModal} title="Link infrastructure" description="Associate a server or virtual machine with this application." footer={<><Button variant="outline" onClick={() => setServerModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="server-form">Link server</Button></>}>
        <form id="server-form" onSubmit={(event) => void submit(event, `/applications/${id}/servers`)} className="space-y-4">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <Field label="Asset" required>
            <NativeSelect name="assetId" required defaultValue="">
              <option value="" disabled>Select asset</option>
              {(assets.data?.data ?? []).map((asset) => (
                <option key={asset.id} value={asset.id}>{asset.hostname} — {asset.assetType.name}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Role" hint="e.g. app, database, web, worker">
            <Input name="role" defaultValue="primary" />
          </Field>
          <Field label="Environment override">
            <NativeSelect name="environmentId" defaultValue="">
              <option value="">Use application environment</option>
              {(environments.data?.data ?? []).map((environment) => (
                <option key={environment.id} value={environment.id}>{environment.name}</option>
              ))}
            </NativeSelect>
          </Field>
        </form>
      </Modal>

      <Modal open={dependencyModal} onOpenChange={setDependencyModal} title="Add dependency" description="Record a directed dependency between applications." footer={<><Button variant="outline" onClick={() => setDependencyModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="dependency-form">Add dependency</Button></>}>
        <form id="dependency-form" onSubmit={(event) => void submit(event, `/applications/${id}/dependencies`, ["verified"])} className="space-y-4">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <Field label="Depends on" required>
            <NativeSelect name="dependsOnApplicationId" required defaultValue="">
              <option value="" disabled>Select application</option>
              {(allApplications.data?.data ?? []).filter((candidate) => candidate.id !== id).map((candidate) => (
                <option key={candidate.id} value={candidate.id}>{candidate.name} ({candidate.code})</option>
              ))}
            </NativeSelect>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Dependency type">
              <Input name="dependencyType" defaultValue="depends_on" />
            </Field>
            <Field label="Criticality">
              <NativeSelect name="criticality" defaultValue="medium">
                {["low", "medium", "high", "critical"].map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </NativeSelect>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" name="verified" value="true" className="h-3.5 w-3.5 rounded border-slate-300" /> Verified relationship
          </label>
        </form>
      </Modal>

      <Modal open={urlModal} onOpenChange={setUrlModal} title="Add endpoint" description="Register a URL for this application." footer={<><Button variant="outline" onClick={() => setUrlModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="url-form">Add URL</Button></>}>
        <form id="url-form" onSubmit={(event) => void submit(event, `/applications/${id}/urls`, ["isPrimary"])} className="space-y-4">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <Field label="URL" required>
            <Input name="url" type="url" required placeholder="https://app.example.com" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Label">
              <Input name="label" placeholder="Production" />
            </Field>
            <Field label="Type">
              <NativeSelect name="type" defaultValue="production">
                {["production", "uat", "sit", "other"].map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </NativeSelect>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" name="isPrimary" value="true" className="h-3.5 w-3.5 rounded border-slate-300" /> Primary endpoint
          </label>
        </form>
      </Modal>
    </div>
  );
}
