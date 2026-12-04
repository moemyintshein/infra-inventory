import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, KeyRound, Pencil, Play, Plug, Plus, Radar, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type ListResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime, humanize, relativeTime } from "@/lib/utils";
import { formToPayload, checkboxValue } from "@/lib/forms";
import { DataTable, TableFooter, type Column } from "@/components/shared/table";
import { FilterBar, PageHeader, SectionCard, StatusBadge } from "@/components/shared/common";
import { Button, Checkbox, Field, Input, Textarea } from "@/components/ui/primitives";
import { Modal } from "@/components/ui/dialog";
import { FilterSelect, NativeSelect } from "@/components/ui/select";

type AnyRecord = Record<string, unknown>;

function integrationConfigText(integration: IntegrationRow | null): string {
  if (!integration?.config) return "";
  const config = { ...integration.config };
  delete config.skipTlsVerify;
  return Object.keys(config).length > 0 ? JSON.stringify(config, null, 2) : "";
}

interface JobRow {
  id: string;
  source: string;
  status: string;
  mode: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  discoveredCount: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  errorCount: number;
  integration: { id: string; name: string; type: string } | null;
  triggeredBy: { email: string } | null;
}

interface IntegrationRow {
  id: string;
  name: string;
  type: string;
  vendor: string | null;
  endpoint: string | null;
  isEnabled: boolean;
  connectionStatus: string;
  lastTestedAt: string | null;
  lastSyncAt: string | null;
  schedule: string | null;
  config?: Record<string, unknown>;
  credential: { id: string; name: string; username: string | null } | null;
  _count?: { jobs: number };
}

interface CredentialRow {
  id: string;
  name: string;
  username: string | null;
  secretType: string;
  rotatedAt: string | null;
  _count?: { integrations: number };
}

interface ScheduleRow {
  id: string;
  integrationId: string;
  cronExpression: string;
  timezone: string;
  isEnabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  integration: { id: string; name: string; type: string; isEnabled: boolean };
}

interface InventorySummary {
  integration: {
    id: string;
    name: string;
    type: string;
    endpoint: string | null;
    connectionStatus: string;
    lastSyncAt: string | null;
    lastTestedAt: string | null;
    isEnabled: boolean;
  };
  assets: { total: number; byType: Array<{ slug: string; name: string; count: number }> };
  vmware: null | {
    manager: null | { id: string; name: string; endpoint: string; version: string | null; connectionStatus: string; lastSyncAt: string | null };
    datacenters: number;
    clusters: number;
    hypervisors: number;
    virtualMachines: number;
    datastores: number;
  };
  storage: null | { systems: number; pools: number; volumes: number; totalBytes: string; usedBytes: string; unhealthy: number };
  kubernetes: null | {
    cluster: null | {
      id: string;
      name: string;
      endpoint: string;
      version: string | null;
      connectionStatus: string;
      lastSyncAt: string | null;
    };
    nodes: number;
    namespaces: number;
    workloads: number;
    pods: number;
    services: number;
    ingresses: number;
    persistentVolumes: number;
  };
  network: null | { devices: number; interfaces: number };
  discovery: {
    jobs: number;
    lastJob: null | {
      id: string;
      status: string;
      mode: string;
      createdAt: string;
      finishedAt: string | null;
      discoveredCount: number;
      createdCount: number;
      updatedCount: number;
      skippedCount: number;
      errorCount: number;
    };
  };
}

export function DiscoveryPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState("all");
  const [source, setSource] = useState("all");
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<string | null>(null);
  const [summaryId, setSummaryId] = useState<string | null>(null);
  const [integrationModal, setIntegrationModal] = useState(false);
  const [editingIntegration, setEditingIntegration] = useState<IntegrationRow | null>(null);
  const [credentialModal, setCredentialModal] = useState(false);
  const [editingCredential, setEditingCredential] = useState<CredentialRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ id: string; status: string; message: string; latencyMs: number } | null>(null);

  const jobs = useQuery({
    queryKey: ["discovery-jobs", status, source, page],
    queryFn: () =>
      api.get<ListResponse<JobRow>>("/discovery/jobs", {
        page,
        pageSize: 25,
        status: status === "all" ? undefined : status,
        source: source === "all" ? undefined : source,
      }),
  });

  const jobDetail = useQuery({
    queryKey: ["discovery-job", detail],
    queryFn: () => api.get<{ data: AnyRecord }>(`/discovery/jobs/${detail}`),
    enabled: Boolean(detail),
  });

  const integrations = useQuery({
    queryKey: ["integrations"],
    queryFn: () => api.get<{ data: IntegrationRow[] }>("/integrations"),
  });

  const credentials = useQuery({
    queryKey: ["credentials"],
    queryFn: () => api.get<{ data: CredentialRow[] }>("/integrations/credentials"),
    enabled: hasPermission("integration:write"),
  });

  const schedules = useQuery({
    queryKey: ["discovery-schedules"],
    queryFn: () => api.get<{ data: ScheduleRow[] }>("/discovery/schedules"),
  });

  const summary = useQuery({
    queryKey: ["integration-summary", summaryId],
    queryFn: () => api.get<{ data: InventorySummary }>(`/integrations/${summaryId}/inventory-summary`),
    enabled: Boolean(summaryId),
  });

  const jobStatus = jobDetail.data?.data.status ? String(jobDetail.data.data.status) : null;
  useEffect(() => {
    if (!jobStatus || !["completed", "partially_completed", "failed", "cancelled"].includes(jobStatus)) return;
    void queryClient.invalidateQueries({ queryKey: ["integrations"] });
    if (summaryId) void queryClient.invalidateQueries({ queryKey: ["integration-summary", summaryId] });
  }, [jobStatus, queryClient, summaryId]);

  const saveIntegration = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const form = event.currentTarget;
    const skipTlsVerify = checkboxValue(form, "skipTlsVerify");
    const isEnabled = checkboxValue(form, "isEnabled");
    const payload = formToPayload(form);
    delete payload.skipTlsVerify;
    delete payload.isEnabled;
    if (editingIntegration) delete payload.type;
    let config: Record<string, unknown> = {};
    if (typeof payload.config === "string") {
      const configText = payload.config.trim();
      if (configText) {
        try {
          config = JSON.parse(configText) as Record<string, unknown>;
        } catch {
          setError("Integration config must be valid JSON");
          return;
        }
      }
    }
    delete config.skipTlsVerify;
    payload.config = { ...config, skipTlsVerify };
    payload.isEnabled = isEnabled;
    try {
      if (editingIntegration) {
        await api.patch(`/integrations/${editingIntegration.id}`, payload);
        toast.success("Integration updated");
      } else {
        await api.post("/integrations", payload);
        toast.success("Integration created");
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["integrations"] }),
        queryClient.invalidateQueries({ queryKey: ["credentials"] }),
      ]);
      setIntegrationModal(false);
      setEditingIntegration(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : editingIntegration ? "Unable to update the integration" : "Unable to create the integration");
    }
  };

  const updateSkipTlsVerify = async (integration: IntegrationRow, checked: boolean) => {
    try {
      await api.patch(`/integrations/${integration.id}`, {
        config: { ...(integration.config ?? {}), skipTlsVerify: checked },
      });
      toast.success(checked ? "TLS verification disabled for this integration" : "TLS verification enabled for this integration");
      await queryClient.invalidateQueries({ queryKey: ["integrations"] });
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Unable to update the integration");
    }
  };

  const saveCredential = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    try {
      const payload = formToPayload(event.currentTarget);
      if (editingCredential) {
        if (!payload.secret) delete payload.secret;
        await api.patch(`/integrations/credentials/${editingCredential.id}`, payload);
        toast.success("Credential updated");
      } else {
        await api.post("/integrations/credentials", payload);
        toast.success("Credential stored (encrypted)");
      }
      await queryClient.invalidateQueries({ queryKey: ["credentials"] });
      await queryClient.invalidateQueries({ queryKey: ["integrations"] });
      setCredentialModal(false);
      setEditingCredential(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to store the credential");
    }
  };

  const deleteCredential = async (credential: CredentialRow) => {
    const usage = credential._count?.integrations ?? 0;
    const detail = usage > 0 ? ` It is used by ${usage} integration(s); detach it there first.` : "";
    if (!window.confirm(`Delete credential "${credential.name}"?${detail}`)) return;
    try {
      await api.delete(`/integrations/credentials/${credential.id}`);
      toast.success("Credential deleted");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["credentials"] }),
        queryClient.invalidateQueries({ queryKey: ["integrations"] }),
      ]);
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Unable to delete the credential");
    }
  };

  const createSchedule = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setScheduleError(null);
    const form = event.currentTarget;
    const payload = formToPayload(form);
    payload.isEnabled = true;
    try {
      await api.post("/discovery/schedules", payload);
      toast.success("Discovery schedule created");
      await queryClient.invalidateQueries({ queryKey: ["discovery-schedules"] });
      form.reset();
    } catch (caught) {
      setScheduleError(caught instanceof Error ? caught.message : "Unable to create the schedule");
    }
  };

  const toggleSchedule = async (schedule: ScheduleRow) => {
    try {
      await api.patch(`/discovery/schedules/${schedule.id}`, { isEnabled: !schedule.isEnabled });
      await queryClient.invalidateQueries({ queryKey: ["discovery-schedules"] });
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const deleteSchedule = async (schedule: ScheduleRow) => {
    if (!window.confirm("Remove this discovery schedule?")) return;
    try {
      await api.delete(`/discovery/schedules/${schedule.id}`);
      toast.success("Schedule removed");
      await queryClient.invalidateQueries({ queryKey: ["discovery-schedules"] });
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const runDiscovery = async (integration: IntegrationRow, mode: "full" | "dry_run") => {
    try {
      const response = await api.post<{ data: { id: string } }>("/discovery/jobs", { integrationId: integration.id, mode });
      toast.success(mode === "dry_run" ? "Discovery preview queued" : "Discovery job queued");
      await queryClient.invalidateQueries({ queryKey: ["discovery-jobs"] });
      setDetail(response.data.id);
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const cancelJob = async (id: string) => {
    try {
      await api.post(`/discovery/jobs/${id}/cancel`);
      toast.success("Cancellation requested");
      await queryClient.invalidateQueries({ queryKey: ["discovery-jobs"] });
      await queryClient.invalidateQueries({ queryKey: ["discovery-job", id] });
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const testIntegration = async (integration: IntegrationRow) => {
    try {
      const response = await api.post<{ data: { status: string; message: string; latencyMs: number } }>(`/integrations/${integration.id}/test`);
      setTestResult({ id: integration.id, ...response.data });
      toast[response.data.status === "connected" ? "success" : "error"](response.data.message);
      await queryClient.invalidateQueries({ queryKey: ["integrations"] });
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const deleteIntegration = async (integration: IntegrationRow) => {
    if (!window.confirm(`Remove integration "${integration.name}"?`)) return;
    try {
      await api.delete(`/integrations/${integration.id}`);
      toast.success("Integration removed");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["integrations"] }),
        queryClient.invalidateQueries({ queryKey: ["credentials"] }),
      ]);
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const columns: Array<Column<JobRow>> = [
    {
      key: "source",
      header: "Job",
      render: (job) => (
        <div>
          <button type="button" className="text-left text-xs font-medium text-slate-900 hover:text-brand-600 hover:underline" onClick={() => setDetail(job.id)}>
            {job.integration?.name ?? humanize(job.source)}
          </button>
          <p className="font-mono text-[10px] text-slate-400">{job.id.slice(0, 8)} · {humanize(job.mode)}</p>
        </div>
      ),
    },
    { key: "status", header: "Status", render: (job) => <StatusBadge status={job.status} /> },
    { key: "discovered", header: "Discovered", align: "right", render: (job) => <span className="text-xs text-slate-600">{job.discoveredCount}</span> },
    { key: "created", header: "Created", align: "right", render: (job) => <span className="text-xs text-emerald-600">{job.createdCount}</span> },
    { key: "updated", header: "Updated", align: "right", render: (job) => <span className="text-xs text-blue-600">{job.updatedCount}</span> },
    { key: "skipped", header: "Skipped", align: "right", render: (job) => <span className="text-xs text-slate-500">{job.skippedCount}</span> },
    { key: "errors", header: "Errors", align: "right", render: (job) => <span className="text-xs text-red-600">{job.errorCount}</span> },
    { key: "createdAt", header: "Started", render: (job) => <span className="text-xs text-slate-500">{formatDateTime(job.createdAt)}</span> },
    { key: "duration", header: "Duration", render: (job) => <span className="text-xs text-slate-500">{job.finishedAt ? `${Math.max(1, Math.round((new Date(job.finishedAt).getTime() - new Date(job.startedAt ?? job.createdAt).getTime()) / 1000))}s` : "—"}</span> },
  ];

  return (
    <div>
      <PageHeader
        title="Discovery & Integrations"
        description="Synchronisation history, integration configuration and encrypted credentials for Ansible, VMware and storage providers."
        breadcrumbs={[{ label: "Operations" }, { label: "Discovery" }]}
        actions={
          hasPermission("integration:write") ? (
            <>
              <Button variant="outline" size="sm" onClick={() => { setError(null); setEditingCredential(null); setCredentialModal(true); }}>
                <KeyRound className="h-3.5 w-3.5" /> Credential
              </Button>
              <Button variant="primary" size="sm" onClick={() => { setError(null); setEditingIntegration(null); setIntegrationModal(true); }}>
                <Plus className="h-3.5 w-3.5" /> New integration
              </Button>
            </>
          ) : null
        }
      />

      <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2 text-[11px] leading-5 text-blue-800">
        Discovery execution supports <strong>device imports, Ansible/AWX, VMware, Kubernetes, Dell storage and network (SNMP/REST)</strong>. Use <strong>Preview</strong>
        for a dry-run diff, <strong>Run</strong> to synchronise, and schedules for cron-based execution. Provider adapters are fixture-tested; live
        validation requires reachable infrastructure endpoints.
      </div>

      <FilterBar className="mb-3">
        <FilterSelect value={status} onValueChange={(value) => { setStatus(value); setPage(1); }} placeholder="All statuses" options={["pending", "running", "completed", "partially_completed", "failed", "cancelled"].map((value) => ({ value, label: humanize(value) }))} />
        <FilterSelect value={source} onValueChange={(value) => { setSource(value); setPage(1); }} placeholder="All sources" options={["vmware", "ansible", "storage_api", "network_api", "kubernetes", "manual", "import"].map((value) => ({ value, label: humanize(value) }))} />
        <Button variant="outline" size="sm" onClick={() => void jobs.refetch()}><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button>
      </FilterBar>

      <DataTable
        columns={columns}
        rows={jobs.data?.data ?? []}
        getRowId={(job) => job.id}
        loading={jobs.isLoading}
        error={jobs.error as Error | null}
        onRetry={() => void jobs.refetch()}
        emptyTitle="No discovery jobs"
        emptyDescription="Synchronisation history appears here once a discovery provider runs."
        emptyIcon={Radar}
        footer={jobs.data?.meta ? <TableFooter page={jobs.data.meta.page} pageSize={jobs.data.meta.pageSize} total={jobs.data.meta.total} totalPages={jobs.data.meta.totalPages} onPageChange={setPage} /> : null}
      />

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <SectionCard title="Integrations" description={`${integrations.data?.data.length ?? 0} configured`}>
          <ul className="divide-y divide-slate-100">
            {(integrations.data?.data ?? []).map((integration) => (
              <li key={integration.id} className="py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-slate-900">
                      <Plug className="h-3 w-3 text-slate-400" /> {integration.name}
                      <span className="rounded bg-slate-100 px-1 py-0.5 text-[9px] uppercase tracking-wide text-slate-500">{humanize(integration.type)}</span>
                    </p>
                    <p className="truncate text-[11px] text-slate-500">{integration.endpoint ?? "No endpoint configured"}</p>
                    <p className="text-[10px] text-slate-400">
                      Credential: {integration.credential?.name ?? "none"} · Last test: {integration.lastTestedAt ? relativeTime(integration.lastTestedAt) : "never"}
                      {" · "}Last sync: {integration.lastSyncAt ? relativeTime(integration.lastSyncAt) : "never"}
                      {integration.schedule ? ` · Schedule: ${integration.schedule}` : ""}
                    </p>
                    {hasPermission("integration:write") ? (
                      <label className="mt-1 flex items-center gap-1.5 text-[10px] text-amber-700">
                        <Checkbox
                          checked={Boolean(integration.config?.skipTlsVerify)}
                          onCheckedChange={(checked) => void updateSkipTlsVerify(integration, checked === true)}
                        />
                        Skip TLS certificate verification (lab only)
                      </label>
                    ) : null}
                    {testResult?.id === integration.id ? (
                      <p className={`mt-1 text-[10px] ${testResult.status === "connected" ? "text-emerald-600" : "text-red-600"}`}>
                        {testResult.message} ({testResult.latencyMs} ms)
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <StatusBadge status={integration.connectionStatus} />
                    <Button variant="ghost" size="xs" onClick={() => setSummaryId(integration.id)}>Summary</Button>
                    {hasPermission("discovery:run") ? (
                      <>
                        <Button variant="ghost" size="xs" onClick={() => void runDiscovery(integration, "dry_run")}>Preview</Button>
                        <Button variant="primary" size="xs" onClick={() => void runDiscovery(integration, "full")}>
                          <Play className="h-3 w-3" /> Run
                        </Button>
                      </>
                    ) : null}
                    {hasPermission("integration:write") ? (
                      <>
                        <Button variant="ghost" size="xs" onClick={() => void testIntegration(integration)}>Test</Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Edit integration"
                          onClick={() => {
                            setError(null);
                            setEditingIntegration(integration);
                            setIntegrationModal(true);
                          }}
                        >
                          <Pencil className="h-3 w-3 text-slate-400" />
                        </Button>
                        <Button variant="ghost" size="icon-sm" onClick={() => void deleteIntegration(integration)} aria-label="Delete integration">
                          <Trash2 className="h-3 w-3 text-slate-400" />
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
            {(integrations.data?.data ?? []).length === 0 ? <li className="py-6 text-center text-xs text-slate-500">No integrations configured.</li> : null}
          </ul>
        </SectionCard>

        <SectionCard title="Credentials" description="Secrets are encrypted at rest and never returned by the API">
          <ul className="divide-y divide-slate-100">
            {(credentials.data?.data ?? []).map((credential) => (
              <li key={credential.id} className="flex items-center justify-between gap-2 py-2.5">
                <div>
                  <p className="text-xs font-medium text-slate-800">{credential.name}</p>
                  <p className="text-[10px] text-slate-400">
                    {credential.username ?? "no username"} · {credential.secretType} · used by {credential._count?.integrations ?? 0} integration(s)
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusBadge status="active" label="Encrypted" />
                  {hasPermission("integration:write") ? (
                    <>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Edit credential"
                        onClick={() => {
                          setError(null);
                          setEditingCredential(credential);
                          setCredentialModal(true);
                        }}
                      >
                        <Pencil className="h-3 w-3 text-slate-400" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Delete credential"
                        onClick={() => void deleteCredential(credential)}
                      >
                        <Trash2 className="h-3 w-3 text-slate-400" />
                      </Button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
            {(credentials.data?.data ?? []).length === 0 ? <li className="py-6 text-center text-xs text-slate-500">No credentials stored.</li> : null}
          </ul>
        </SectionCard>
      </div>

      <div className="mt-4">
        <SectionCard
          title="Discovery schedules"
          description="Cron-based discovery through the BullMQ scheduler. Disabled schedules remain in the list but do not run."
          actions={
            <span className="flex items-center gap-1 text-[11px] text-slate-400">
              <CalendarClock className="h-3 w-3" /> {schedules.data?.data.length ?? 0} schedule(s)
            </span>
          }
        >
          {scheduleError ? <p className="mb-2 rounded bg-red-50 px-3 py-2 text-xs text-red-700">{scheduleError}</p> : null}
          <form onSubmit={(event) => void createSchedule(event)} className="mb-3 grid gap-2 sm:grid-cols-[1fr_150px_110px_auto]">
            <NativeSelect name="integrationId" required defaultValue="">
              <option value="" disabled>Select integration</option>
              {(integrations.data?.data ?? []).filter((integration) => integration.isEnabled).map((integration) => (
                <option key={integration.id} value={integration.id}>{integration.name}</option>
              ))}
            </NativeSelect>
            <Input name="cronExpression" required placeholder="0 2 * * *" aria-label="Cron expression" />
            <Input name="timezone" defaultValue="UTC" aria-label="Timezone" placeholder="UTC" />
            <Button variant="outline" size="sm" type="submit">Add schedule</Button>
          </form>
          <ul className="divide-y divide-slate-100">
            {(schedules.data?.data ?? []).map((schedule) => (
              <li key={schedule.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-slate-900">
                    <CalendarClock className="h-3 w-3 text-slate-400" /> {schedule.integration.name}
                    <span className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[9px] text-slate-500">{schedule.cronExpression}</span>
                  </p>
                  <p className="text-[10px] text-slate-400">
                    {schedule.timezone} · Next: {schedule.nextRunAt ? formatDateTime(schedule.nextRunAt) : "not scheduled"}
                    {" · "}Last: {schedule.lastRunAt ? formatDateTime(schedule.lastRunAt) : "never"}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <StatusBadge status={schedule.isEnabled ? "active" : "disabled"} label={schedule.isEnabled ? "Enabled" : "Disabled"} />
                  {hasPermission("discovery:run") ? (
                    <>
                      <Button variant="ghost" size="xs" onClick={() => void toggleSchedule(schedule)}>
                        {schedule.isEnabled ? "Disable" : "Enable"}
                      </Button>
                      <Button variant="ghost" size="icon-sm" onClick={() => void deleteSchedule(schedule)} aria-label="Delete schedule">
                        <Trash2 className="h-3 w-3 text-slate-400" />
                      </Button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
            {(schedules.data?.data ?? []).length === 0 ? <li className="py-6 text-center text-xs text-slate-500">No schedules configured.</li> : null}
          </ul>
        </SectionCard>
      </div>

      <Modal
        open={Boolean(summaryId)}
        onOpenChange={(open) => !open && setSummaryId(null)}
        title="Integration inventory summary"
        size="lg"
      >
        {summary.isLoading ? (
          <p className="py-6 text-center text-xs text-slate-500">Loading summary…</p>
        ) : summary.isError ? (
          <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{(summary.error as Error).message}</p>
        ) : summary.data ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2">
              <p className="text-xs font-semibold text-slate-900">{summary.data.data.integration.name}</p>
              <p className="truncate text-[11px] text-slate-500">{summary.data.data.integration.endpoint ?? "No endpoint"}</p>
              <p className="text-[10px] text-slate-400">
                Status: {summary.data.data.integration.connectionStatus} · Last sync:{" "}
                {summary.data.data.integration.lastSyncAt ? formatDateTime(summary.data.data.integration.lastSyncAt) : "never"}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ["Assets", summary.data.data.assets.total],
                ...(summary.data.data.vmware
                  ? [
                      ["vCenters", summary.data.data.vmware.manager ? 1 : 0],
                      ["Datacenters", summary.data.data.vmware.datacenters],
                      ["Clusters", summary.data.data.vmware.clusters],
                      ["ESXi hosts", summary.data.data.vmware.hypervisors],
                      ["VMs", summary.data.data.vmware.virtualMachines],
                      ["Datastores", summary.data.data.vmware.datastores],
                    ]
                  : []),
                ...(summary.data.data.storage
                  ? [
                      ["Storage systems", summary.data.data.storage.systems],
                      ["Pools", summary.data.data.storage.pools],
                      ["Volumes", summary.data.data.storage.volumes],
                      ["Unhealthy", summary.data.data.storage.unhealthy],
                    ]
                  : []),
                ...(summary.data.data.kubernetes
                  ? [
                      ["Clusters", summary.data.data.kubernetes.cluster ? 1 : 0],
                      ["Nodes", summary.data.data.kubernetes.nodes],
                      ["Namespaces", summary.data.data.kubernetes.namespaces],
                      ["Workloads", summary.data.data.kubernetes.workloads],
                      ["Pods", summary.data.data.kubernetes.pods],
                      ["Services", summary.data.data.kubernetes.services],
                      ["Ingresses", summary.data.data.kubernetes.ingresses],
                      ["PVs", summary.data.data.kubernetes.persistentVolumes],
                    ]
                  : []),
                ...(summary.data.data.network
                  ? [
                      ["Devices", summary.data.data.network.devices],
                      ["Interfaces", summary.data.data.network.interfaces],
                    ]
                  : []),
                ["Discovery jobs", summary.data.data.discovery.jobs],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded border border-slate-200 px-2 py-1.5">
                  <p className="text-[10px] uppercase tracking-wide text-slate-400">{label}</p>
                  <p className="text-sm font-semibold text-slate-800">{String(value)}</p>
                </div>
              ))}
            </div>

            {summary.data.data.discovery.lastJob ? (
              <div className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
                Last job: <StatusBadge status={summary.data.data.discovery.lastJob.status} /> ·{" "}
                {summary.data.data.discovery.lastJob.createdCount} created,{" "}
                {summary.data.data.discovery.lastJob.updatedCount} updated,{" "}
                {summary.data.data.discovery.lastJob.errorCount} error(s)
                <button
                  type="button"
                  className="ml-2 text-brand-600 hover:underline"
                  onClick={() => {
                    setSummaryId(null);
                    setDetail(summary.data.data.discovery.lastJob!.id);
                  }}
                >
                  View job
                </button>
              </div>
            ) : null}

            <div>
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Assets by type</p>
              <ul className="space-y-1">
                {summary.data.data.assets.byType.map((type) => (
                  <li key={type.slug} className="flex items-center justify-between rounded border border-slate-100 px-2 py-1 text-[11px]">
                    <span className="text-slate-700">{type.name}</span>
                    <span className="font-medium text-slate-900">{type.count}</span>
                  </li>
                ))}
                {summary.data.data.assets.byType.length === 0 ? (
                  <li className="py-2 text-center text-[11px] text-slate-500">No assets have been discovered yet.</li>
                ) : null}
              </ul>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal open={Boolean(detail)} onOpenChange={(open) => !open && setDetail(null)} title="Discovery job detail" size="lg">
        {jobDetail.isLoading ? (
          <p className="py-6 text-center text-xs text-slate-500">Loading…</p>
        ) : jobDetail.data ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[10px] text-slate-400">Job {String(jobDetail.data.data.id).slice(0, 8)}</p>
              {hasPermission("discovery:run") && ["pending", "running"].includes(String(jobDetail.data.data.status)) ? (
                <Button variant="outline" size="xs" onClick={() => void cancelJob(String(jobDetail.data.data.id))}>
                  Cancel job
                </Button>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              {[
                ["Source", humanize(String(jobDetail.data.data.source))],
                ["Status", humanize(String(jobDetail.data.data.status))],
                ["Mode", humanize(String(jobDetail.data.data.mode))],
                ["Duration", jobDetail.data.data.finishedAt ? `${Math.max(1, Math.round((new Date(String(jobDetail.data.data.finishedAt)).getTime() - new Date(String(jobDetail.data.data.startedAt ?? jobDetail.data.data.createdAt)).getTime()) / 1000))}s` : "—"],
                ["Discovered", String(jobDetail.data.data.discoveredCount)],
                ["Created", String(jobDetail.data.data.createdCount)],
                ["Updated", String(jobDetail.data.data.updatedCount)],
                ["Errors", String(jobDetail.data.data.errorCount)],
              ].map(([label, value]) => (
                <div key={label} className="rounded border border-slate-200 px-2 py-1.5">
                  <p className="text-[10px] uppercase tracking-wide text-slate-400">{label}</p>
                  <p className="text-xs font-medium text-slate-800">{value}</p>
                </div>
              ))}
            </div>

            {jobDetail.data.data.errorDetails ? (
              <div className="rounded-lg border border-red-200 bg-red-50 p-2.5">
                <p className="text-[11px] font-semibold text-red-700">Error details</p>
                <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap font-mono text-[10px] text-red-700">{JSON.stringify(jobDetail.data.data.errorDetails, null, 2)}</pre>
              </div>
            ) : null}

            <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-sm">
                <thead><tr className="table-header">{["Entity", "External ID", "Action", "Asset", "Message"].map((header) => <th key={header} className="px-2 py-1.5 font-semibold">{header}</th>)}</tr></thead>
                <tbody>
                  {((jobDetail.data.data.results as AnyRecord[]) ?? []).map((result) => (
                    <tr key={String(result.id)}>
                      <td className="border-b border-slate-100 px-2 py-1.5 text-[11px] text-slate-700">{humanize(String(result.entityType))}</td>
                      <td className="border-b border-slate-100 px-2 py-1.5 font-mono text-[10px] text-slate-500">{String(result.externalId ?? "—")}</td>
                      <td className="border-b border-slate-100 px-2 py-1.5"><StatusBadge status={String(result.action)} label={humanize(String(result.action))} /></td>
                      <td className="border-b border-slate-100 px-2 py-1.5 text-[11px] text-slate-600">{String((result.asset as AnyRecord | null)?.hostname ?? "—")}</td>
                      <td className="border-b border-slate-100 px-2 py-1.5 text-[11px] text-slate-600">{String(result.message ?? "—")}</td>
                    </tr>
                  ))}
                  {((jobDetail.data.data.results as AnyRecord[]) ?? []).length === 0 ? (
                    <tr><td colSpan={5} className="px-3 py-6 text-center text-xs text-slate-500">No per-record results were stored for this job.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={integrationModal}
        onOpenChange={(open) => {
          setIntegrationModal(open);
          if (!open) setEditingIntegration(null);
        }}
        title={editingIntegration ? `Edit ${editingIntegration.name}` : "New integration"}
        description={
          editingIntegration
            ? "Update the endpoint, provider settings or attached credential. Discovery history is preserved."
            : "Endpoint configuration only; credentials are stored separately and encrypted."
        }
        footer={
          <>
            <Button variant="outline" onClick={() => { setIntegrationModal(false); setEditingIntegration(null); }}>Cancel</Button>
            <Button variant="primary" type="submit" form="integration-form">
              {editingIntegration ? "Save changes" : "Create integration"}
            </Button>
          </>
        }
      >
        <form
          key={editingIntegration?.id ?? "new"}
          id="integration-form"
          onSubmit={(event) => void saveIntegration(event)}
          className="space-y-3"
        >
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" required><Input name="name" required defaultValue={editingIntegration?.name ?? ""} placeholder="vcenter-prod" /></Field>
            <Field
              label="Type"
              required
              hint={editingIntegration ? "The provider type cannot be changed after creation." : undefined}
            >
              <NativeSelect name="type" defaultValue={editingIntegration?.type ?? "vmware"} disabled={Boolean(editingIntegration)}>
                {["vmware", "ansible", "storage_powerstore", "storage_unity", "storage_powerprotect", "network", "kubernetes", "device_import"].map((value) => (
                  <option key={value} value={value}>{humanize(value)}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Endpoint" className="sm:col-span-2"><Input name="endpoint" type="url" defaultValue={editingIntegration?.endpoint ?? ""} placeholder="https://vcenter.example.com" /></Field>
            <Field label="Vendor"><Input name="vendor" defaultValue={editingIntegration?.vendor ?? ""} placeholder="Broadcom" /></Field>
            <Field label="Schedule (cron)"><Input name="schedule" defaultValue={editingIntegration?.schedule ?? ""} placeholder="0 2 * * *" /></Field>
            <Field label="Config (JSON)" className="sm:col-span-2" hint="Provider settings. Kubernetes: clusterName, namespaceAllowlist, caPem, maxObjects">
              <Textarea name="config" rows={4} defaultValue={integrationConfigText(editingIntegration)} placeholder={'{\n  "hosts": [{ "hostname": "srv-01.example.com" }]\n}'} />
            </Field>
            <label className="flex items-start gap-2 text-xs text-slate-600 sm:col-span-2">
              <input type="checkbox" name="isEnabled" defaultChecked={editingIntegration ? editingIntegration.isEnabled : true} className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300" />
              <span>
                Integration enabled
                <span className="block text-[11px] text-slate-400">
                  Disabled integrations stay configured but are skipped by discovery schedules.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-xs text-slate-600 sm:col-span-2">
              <input type="checkbox" name="skipTlsVerify" defaultChecked={Boolean(editingIntegration?.config?.skipTlsVerify)} className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300" />
              <span>
                Skip TLS certificate verification for this integration
                <span className="block text-[11px] text-amber-700">
                  Lab only. Use the VMware VMCA root or a trusted CA in production.
                </span>
              </span>
            </label>
            <Field label="Credential" className="sm:col-span-2">
              <NativeSelect key={`credential-${credentials.data?.data.length ?? 0}`} name="credentialId" defaultValue={editingIntegration?.credential?.id ?? ""}>
                <option value="">No credential</option>
                {(credentials.data?.data ?? []).map((credential) => <option key={credential.id} value={credential.id}>{credential.name}</option>)}
              </NativeSelect>
            </Field>
          </div>
        </form>
      </Modal>

      <Modal
        open={credentialModal}
        onOpenChange={(open) => {
          setCredentialModal(open);
          if (!open) setEditingCredential(null);
        }}
        title={editingCredential ? `Edit ${editingCredential.name}` : "New credential"}
        description="The secret is encrypted with AES-256-GCM before it is stored."
        footer={
          <>
            <Button variant="outline" onClick={() => { setCredentialModal(false); setEditingCredential(null); }}>Cancel</Button>
            <Button variant="primary" type="submit" form="credential-form">
              {editingCredential ? "Save credential" : "Store credential"}
            </Button>
          </>
        }
      >
        <form
          key={editingCredential?.id ?? "new"}
          id="credential-form"
          onSubmit={(event) => void saveCredential(event)}
          className="space-y-3"
        >
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <Field label="Name" required><Input name="name" required defaultValue={editingCredential?.name ?? ""} placeholder="vcenter-service-account" /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Username"><Input name="username" autoComplete="off" defaultValue={editingCredential?.username ?? ""} /></Field>
            <Field label="Secret type">
              <NativeSelect name="secretType" defaultValue={editingCredential?.secretType ?? "password"}>
                {["password", "token", "ssh_key"].map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </NativeSelect>
            </Field>
          </div>
          <Field
            label="Secret"
            required={!editingCredential}
            hint={editingCredential ? "Leave blank to keep the current secret." : undefined}
          >
            <Input name="secret" type="password" required={!editingCredential} autoComplete="new-password" />
          </Field>
        </form>
      </Modal>
    </div>
  );
}
