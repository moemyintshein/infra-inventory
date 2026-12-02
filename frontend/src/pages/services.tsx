import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plug, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type ListResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { humanize } from "@/lib/utils";
import { formToPayload } from "@/lib/forms";
import { DataTable, TableFooter } from "@/components/shared/table";
import { FilterBar, PageHeader, SearchInput, StatusBadge } from "@/components/shared/common";
import { ExportMenu } from "@/components/shared/export-menu";
import { Button, Field, Input, Textarea } from "@/components/ui/primitives";
import { Modal } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlays";

type AnyRecord = Record<string, unknown>;

interface ServiceRow {
  id: string;
  name: string;
  displayName: string | null;
  serviceType: string | null;
  vendor: string | null;
  version: string | null;
  _count?: { assetServices: number };
}

interface PortRow {
  id: string;
  portNumber: number;
  protocol: string;
  serviceName: string | null;
  processName: string | null;
  bindAddress: string;
  listeningStatus: string;
  source: string;
  isFirewallRule: boolean;
  asset: { id: string; hostname: string; displayName: string | null };
}

export function ServicesPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState("catalog");
  const [q, setQ] = useState("");
  const [portNumber, setPortNumber] = useState("");
  const [serviceId, setServiceId] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [serviceModal, setServiceModal] = useState(false);
  const [assignModal, setAssignModal] = useState(false);
  const [portModal, setPortModal] = useState(false);
  const [webModal, setWebModal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const services = useQuery({
    queryKey: ["services", q],
    queryFn: () => api.get<{ data: ServiceRow[] }>("/services", { q: q || undefined }),
  });
  const assignments = useQuery({
    queryKey: ["service-assignments", q, serviceId, page, pageSize],
    queryFn: () =>
      api.get<ListResponse<AnyRecord>>("/services/assignments", {
        page,
        pageSize,
        q: q || undefined,
        serviceId: serviceId === "all" ? undefined : serviceId,
      }),
    enabled: tab === "installed",
  });
  const ports = useQuery({
    queryKey: ["ports", q, portNumber, page, pageSize],
    queryFn: () =>
      api.get<ListResponse<PortRow>>("/ports", {
        page,
        pageSize,
        q: q || undefined,
        portNumber: portNumber || undefined,
      }),
    enabled: tab === "ports",
  });
  const webServices = useQuery({
    queryKey: ["web-services", q],
    queryFn: () => api.get<{ data: AnyRecord[] }>("/web-services", { q: q || undefined }),
    enabled: tab === "web",
  });
  const assets = useQuery({
    queryKey: ["assets", "lookup"],
    queryFn: () => api.get<{ data: Array<{ id: string; hostname: string; displayName: string | null }> }>("/assets/lookup"),
    enabled: assignModal || portModal || webModal,
  });

  const applications = useQuery({
    queryKey: ["applications", "lookup"],
    queryFn: () => api.get<ListResponse<{ id: string; name: string; code: string }>>("/applications", { pageSize: 200 }),
    enabled: webModal,
  });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["services"] }),
      queryClient.invalidateQueries({ queryKey: ["service-assignments"] }),
      queryClient.invalidateQueries({ queryKey: ["ports"] }),
      queryClient.invalidateQueries({ queryKey: ["web-services"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  };

  const removeService = useMutation({
    mutationFn: (id: string) => api.delete(`/services/${id}`),
    onSuccess: async () => { toast.success("Service removed"); await invalidate(); },
    onError: (error: Error) => toast.error(error.message),
  });
  const removePort = useMutation({
    mutationFn: (id: string) => api.delete(`/ports/${id}`),
    onSuccess: async () => { toast.success("Port removed"); await invalidate(); },
    onError: (error: Error) => toast.error(error.message),
  });
  const removeAssignment = useMutation({
    mutationFn: (id: string) => api.delete(`/services/assignments/${id}`),
    onSuccess: async () => { toast.success("Service assignment removed"); await invalidate(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const submit = async (event: React.FormEvent<HTMLFormElement>, endpoint: string, done: () => void) => {
    event.preventDefault();
    setError(null);
    try {
      await api.post(endpoint, formToPayload(event.currentTarget));
      await invalidate();
      toast.success("Saved");
      done();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save");
    }
  };

  const switchTab = (value: string) => {
    setTab(value);
    setQ("");
    setPage(1);
  };

  const action = () => {
    if (!hasPermission("service:write") && !hasPermission("port:write")) return null;
    if (tab === "catalog") return <Button variant="primary" size="sm" onClick={() => setServiceModal(true)}><Plus className="h-3.5 w-3.5" /> New service</Button>;
    if (tab === "installed") return <Button variant="primary" size="sm" onClick={() => setAssignModal(true)}><Plus className="h-3.5 w-3.5" /> Assign service</Button>;
    if (tab === "ports") return <Button variant="primary" size="sm" onClick={() => setPortModal(true)}><Plus className="h-3.5 w-3.5" /> New port</Button>;
    if (tab === "web") return <Button variant="primary" size="sm" onClick={() => setWebModal(true)}><Plus className="h-3.5 w-3.5" /> New web service</Button>;
    return null;
  };

  const exportTarget =
    tab === "installed"
      ? {
          path: "/export/service-assignments",
          query: { q: q || undefined, serviceId: serviceId === "all" ? undefined : serviceId },
        }
      : tab === "ports"
        ? { path: "/export/ports", query: { q: q || undefined, portNumber: portNumber || undefined } }
        : tab === "web"
          ? { path: "/export/web-services", query: { q: q || undefined } }
          : { path: "/export/services", query: { q: q || undefined } };

  return (
    <div>
      <PageHeader
        title="Services & Ports"
        description="Service catalogue, installed services, TCP/UDP listeners and published web endpoints."
        breadcrumbs={[{ label: "Inventory" }, { label: "Services & Ports" }]}
        actions={
          <>
            <ExportMenu path={exportTarget.path} query={exportTarget.query} />
            {action()}
          </>
        }
      />

      <Tabs value={tab} onValueChange={switchTab}>
        <TabsList>
          <TabsTrigger value="catalog">Service catalogue</TabsTrigger>
          <TabsTrigger value="installed">Installed services</TabsTrigger>
          <TabsTrigger value="ports">Ports</TabsTrigger>
          <TabsTrigger value="web">Web services</TabsTrigger>
        </TabsList>

        <TabsContent value="catalog">
          <div className="mb-3">
            <SearchInput value={q} onChange={setQ} placeholder="Search service name or vendor…" className="w-full sm:w-72" />
          </div>
          <div className="surface overflow-hidden">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr className="table-header">{["Service", "Type", "Vendor", "Version", "Installed on", ""].map((header) => <th key={header} className="px-3 py-2 font-semibold">{header}</th>)}</tr></thead>
              <tbody>
                {(services.data?.data ?? []).map((service) => (
                  <tr key={service.id}>
                    <td className="border-b border-slate-100 px-3 py-2">
                      <p className="text-xs font-medium text-slate-900">{service.displayName ?? service.name}</p>
                      <p className="text-[11px] text-slate-400">{service.name}</p>
                    </td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{service.serviceType ?? "—"}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{service.vendor ?? "—"}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{service.version ?? "—"}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{service._count?.assetServices ?? 0} asset(s)</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-right">
                      {hasPermission("service:delete") ? (
                        <Button variant="ghost" size="icon-sm" onClick={() => removeService.mutate(service.id)} aria-label="Delete service">
                          <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {(services.data?.data ?? []).length === 0 ? <tr><td colSpan={6} className="px-3 py-8 text-center text-xs text-slate-500">No services in the catalogue.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="installed">
          <FilterBar className="mb-3">
            <SearchInput value={q} onChange={(value) => { setQ(value); setPage(1); }} placeholder="Search hostname or service…" className="w-full sm:w-72" />
            <NativeSelect value={serviceId} onChange={(event) => { setServiceId(event.target.value); setPage(1); }} className="h-8 w-auto text-xs">
              <option value="all">All services</option>
              {(services.data?.data ?? []).map((service) => <option key={service.id} value={service.id}>{service.displayName ?? service.name}</option>)}
            </NativeSelect>
          </FilterBar>
          <DataTable
            columns={[
              { key: "asset", header: "Asset", render: (row) => {
                const asset = row.asset as AnyRecord;
                return <Link to={`/assets/${asset.id}`} className="text-xs font-medium text-brand-600 hover:underline">{String(asset.hostname)}</Link>;
              } },
              { key: "service", header: "Service", render: (row) => <span className="text-xs text-slate-700">{String(((row.service as AnyRecord).displayName) ?? ((row.service as AnyRecord).name))}</span> },
              { key: "processName", header: "Process", render: (row) => <span className="font-mono text-[11px] text-slate-500">{String(row.processName ?? "—")}</span> },
              { key: "startupType", header: "Startup", render: (row) => <span className="text-xs text-slate-600">{humanize(String(row.startupType))}</span> },
              { key: "runningStatus", header: "Status", render: (row) => <StatusBadge status={String(row.runningStatus)} /> },
              { key: "source", header: "Source", render: (row) => <span className="text-xs text-slate-500">{humanize(String(row.source))}</span> },
              { key: "actions", header: "", align: "right", render: (row) =>
                hasPermission("service:delete") ? (
                  <Button variant="ghost" size="icon-sm" onClick={() => removeAssignment.mutate(String(row.id))} aria-label="Remove assignment">
                    <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                  </Button>
                ) : null },
            ]}
            rows={assignments.data?.data ?? []}
            getRowId={(row) => String(row.id)}
            loading={assignments.isLoading}
            error={assignments.error as Error | null}
            onRetry={() => void assignments.refetch()}
            emptyTitle="No installed services"
            emptyDescription="Assign a catalogue service to an asset to track its runtime state."
            footer={assignments.data?.meta ? <TableFooter page={assignments.data.meta.page} pageSize={assignments.data.meta.pageSize} total={assignments.data.meta.total} totalPages={assignments.data.meta.totalPages} onPageChange={setPage} /> : null}
          />
        </TabsContent>

        <TabsContent value="ports">
          <FilterBar className="mb-3">
            <SearchInput value={q} onChange={(value) => { setQ(value); setPage(1); }} placeholder="Search hostname, service, process…" className="w-full sm:w-72" />
            <div className="flex items-center gap-1.5">
              <Input value={portNumber} onChange={(event) => { setPortNumber(event.target.value.replace(/[^0-9]/g, "")); setPage(1); }} placeholder="Port (e.g. 443)" className="h-8 w-32 text-xs" inputMode="numeric" />
              <span className="text-[11px] text-slate-400">e.g. find every server using 443</span>
            </div>
          </FilterBar>
          <DataTable
            columns={[
              { key: "portNumber", header: "Port", render: (port) => <span className="font-mono text-xs font-semibold text-slate-900">{port.portNumber}</span> },
              { key: "protocol", header: "Protocol", render: (port) => <span className="text-xs text-slate-600">{port.protocol.toUpperCase()}</span> },
              { key: "asset", header: "Host", render: (port) => <Link to={`/assets/${port.asset.id}`} className="text-xs font-medium text-brand-600 hover:underline">{port.asset.hostname}</Link> },
              { key: "serviceName", header: "Service", render: (port) => <span className="text-xs text-slate-600">{port.serviceName ?? "—"}</span> },
              { key: "processName", header: "Process", render: (port) => <span className="font-mono text-[11px] text-slate-500">{port.processName ?? "—"}</span> },
              { key: "bindAddress", header: "Bind address", render: (port) => <span className="font-mono text-[11px] text-slate-500">{port.bindAddress}</span> },
              { key: "listeningStatus", header: "State", render: (port) => <StatusBadge status={port.listeningStatus} /> },
              { key: "type", header: "Type", render: (port) => port.isFirewallRule ? <StatusBadge status="reserved" label="Firewall rule" /> : <span className="text-[11px] text-slate-500">Discovered</span> },
              { key: "actions", header: "", align: "right", render: (port) =>
                hasPermission("port:delete") ? (
                  <Button variant="ghost" size="icon-sm" onClick={() => removePort.mutate(port.id)} aria-label="Delete port">
                    <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                  </Button>
                ) : null },
            ]}
            rows={ports.data?.data ?? []}
            getRowId={(port) => port.id}
            loading={ports.isLoading}
            error={ports.error as Error | null}
            onRetry={() => void ports.refetch()}
            emptyTitle="No ports found"
            emptyDescription="Ports are populated by discovery or added manually for documented rules."
            footer={ports.data?.meta ? <TableFooter page={ports.data.meta.page} pageSize={ports.data.meta.pageSize} total={ports.data.meta.total} totalPages={ports.data.meta.totalPages} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} /> : null}
          />
        </TabsContent>

        <TabsContent value="web">
          <div className="mb-3">
            <SearchInput value={q} onChange={setQ} placeholder="Search web service or URL…" className="w-full sm:w-72" />
          </div>
          <div className="surface overflow-hidden">
            <table className="w-full min-w-[820px] text-sm">
              <thead><tr className="table-header">{["Name", "URL", "Protocol", "Auth", "Application", "Asset", "Status"].map((header) => <th key={header} className="px-3 py-2 font-semibold">{header}</th>)}</tr></thead>
              <tbody>
                {(webServices.data?.data ?? []).map((service) => (
                  <tr key={String(service.id)}>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs font-medium text-slate-900">{String(service.name)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-brand-600">{String(service.url)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{String(service.protocol)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{String(service.authType ?? "—")}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{String((service.application as AnyRecord | null)?.name ?? "—")}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{String((service.asset as AnyRecord | null)?.hostname ?? "—")}</td>
                    <td className="border-b border-slate-100 px-3 py-2"><StatusBadge status={String(service.status)} /></td>
                  </tr>
                ))}
                {(webServices.data?.data ?? []).length === 0 ? <tr><td colSpan={7} className="px-3 py-8 text-center text-xs text-slate-500">No web services registered.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </TabsContent>
      </Tabs>

      <Modal open={serviceModal} onOpenChange={setServiceModal} title="New service" footer={<><Button variant="outline" onClick={() => setServiceModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="service-form">Create service</Button></>}>
        <form id="service-form" onSubmit={(event) => void submit(event, "/services", () => setServiceModal(false))} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" required><Input name="name" required placeholder="nginx" /></Field>
            <Field label="Display name"><Input name="displayName" placeholder="Nginx Web Server" /></Field>
            <Field label="Type"><Input name="serviceType" placeholder="web" /></Field>
            <Field label="Vendor"><Input name="vendor" /></Field>
            <Field label="Version"><Input name="version" placeholder="1.26" /></Field>
            <Field label="Description" className="sm:col-span-2"><Textarea name="description" rows={2} /></Field>
          </div>
        </form>
      </Modal>

      <Modal open={assignModal} onOpenChange={setAssignModal} title="Assign service to asset" footer={<><Button variant="outline" onClick={() => setAssignModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="assign-service-form">Assign service</Button></>}>
        <form id="assign-service-form" onSubmit={(event) => void submit(event, "/services/assignments", () => setAssignModal(false))} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <Field label="Asset" required>
            <NativeSelect name="assetId" required defaultValue="">
              <option value="" disabled>Select asset</option>
              {(assets.data?.data ?? []).map((asset) => <option key={asset.id} value={asset.id}>{asset.hostname}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Service" required>
            <NativeSelect name="serviceId" required defaultValue="">
              <option value="" disabled>Select service</option>
              {(services.data?.data ?? []).map((service) => <option key={service.id} value={service.id}>{service.displayName ?? service.name}</option>)}
            </NativeSelect>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Startup type">
              <NativeSelect name="startupType" defaultValue="unknown">
                {["automatic", "automatic_delayed", "manual", "disabled", "unknown"].map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Running status">
              <NativeSelect name="runningStatus" defaultValue="running">
                {["running", "stopped", "failed", "unknown"].map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Process name"><Input name="processName" /></Field>
            <Field label="Version"><Input name="version" /></Field>
          </div>
        </form>
      </Modal>

      <Modal open={portModal} onOpenChange={setPortModal} title="New port" footer={<><Button variant="outline" onClick={() => setPortModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="port-form">Create port</Button></>}>
        <form id="port-form" onSubmit={(event) => void submit(event, "/ports", () => setPortModal(false))} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <Field label="Asset" required>
            <NativeSelect name="assetId" required defaultValue="">
              <option value="" disabled>Select asset</option>
              {(assets.data?.data ?? []).map((asset) => <option key={asset.id} value={asset.id}>{asset.hostname}</option>)}
            </NativeSelect>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Port number" required><Input name="portNumber" type="number" min={1} max={65535} required /></Field>
            <Field label="Protocol">
              <NativeSelect name="protocol" defaultValue="tcp"><option value="tcp">TCP</option><option value="udp">UDP</option></NativeSelect>
            </Field>
            <Field label="Service name"><Input name="serviceName" placeholder="https" /></Field>
            <Field label="Process name"><Input name="processName" placeholder="nginx" /></Field>
            <Field label="Bind address"><Input name="bindAddress" defaultValue="0.0.0.0" /></Field>
            <Field label="Listening status">
              <NativeSelect name="listeningStatus" defaultValue="listening">
                {["listening", "not_listening", "unknown"].map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </NativeSelect>
            </Field>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" name="isFirewallRule" value="true" className="h-3.5 w-3.5 rounded border-slate-300" /> Documented firewall rule (not a discovered listener)
          </label>
        </form>
      </Modal>

      <Modal open={webModal} onOpenChange={setWebModal} title="New web service" footer={<><Button variant="outline" onClick={() => setWebModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="web-form">Create web service</Button></>}>
        <form
          id="web-form"
          onSubmit={async (event) => {
            event.preventDefault();
            setError(null);
            try {
              await api.post("/web-services", formToPayload(event.currentTarget));
              await invalidate();
              toast.success("Web service created");
              setWebModal(false);
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : "Unable to save");
            }
          }}
          className="space-y-3"
        >
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" required><Input name="name" required /></Field>
            <Field label="URL" required><Input name="url" type="url" required placeholder="https://app.example.com" /></Field>
            <Field label="Protocol">
              <NativeSelect name="protocol" defaultValue="https">{["http", "https", "tcp", "udp", "other"].map((value) => <option key={value} value={value}>{value.toUpperCase()}</option>)}</NativeSelect>
            </Field>
            <Field label="Port"><Input name="port" type="number" min={1} max={65535} /></Field>
            <Field label="Path"><Input name="path" defaultValue="/" /></Field>
            <Field label="Auth type"><Input name="authType" placeholder="SAML, OIDC…" /></Field>
            <Field label="Application">
              <NativeSelect name="applicationId" defaultValue="">
                <option value="">Unassigned</option>
                {(applications.data?.data ?? []).map((application) => (
                  <option key={application.id} value={application.id}>{application.name} ({application.code})</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Asset">
              <NativeSelect name="assetId" defaultValue="">
                <option value="">Unassigned</option>
                {(assets.data?.data ?? []).map((asset) => (
                  <option key={asset.id} value={asset.id}>{asset.hostname}</option>
                ))}
              </NativeSelect>
            </Field>
          </div>
        </form>
      </Modal>

      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400">
        <Plug className="h-3 w-3" /> Discovered listeners are distinguished from manually documented firewall rules; firewall entries never overwrite discovered facts.
      </p>
    </div>
  );
}
