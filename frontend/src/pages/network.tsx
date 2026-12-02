import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Network, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type ListResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { humanize } from "@/lib/utils";
import { formToPayload } from "@/lib/forms";
import { DataTable, TableFooter, type Column } from "@/components/shared/table";
import { FilterBar, PageHeader, SearchInput, StatusBadge } from "@/components/shared/common";
import { ExportMenu } from "@/components/shared/export-menu";
import { Button, Checkbox, Field, Input } from "@/components/ui/primitives";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { FilterSelect, NativeSelect } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlays";
import type { ReferenceItem } from "@/lib/types";

type AnyRecord = Record<string, unknown>;

interface DeviceRow {
  id: string;
  hostname: string | null;
  managementIp: string | null;
  vendor: string | null;
  model: string | null;
  serialNumber: string | null;
  firmware: string | null;
  deviceRole: string;
  portCount: number | null;
  environment: { id: string; name: string } | null;
  asset: { id: string; hostname: string } | null;
}

interface IpRow {
  id: string;
  address: string;
  assignmentStatus: string;
  hostname: string | null;
  dnsName: string | null;
  notes: string | null;
  subnet: { id: string; cidr: string; name: string } | null;
  vlan: { id: string; vlanId: number; name: string } | null;
  environment: { id: string; name: string } | null;
  asset: { id: string; hostname: string; displayName: string | null } | null;
}

export function NetworkPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState(searchParams.get("tab") ?? "devices");

  const [deviceModal, setDeviceModal] = useState(false);
  const [vlanModal, setVlanModal] = useState(false);
  const [subnetModal, setSubnetModal] = useState(false);
  const [ipModal, setIpModal] = useState(false);
  const [assignTarget, setAssignTarget] = useState<IpRow | null>(null);
  const [deleteDeviceTarget, setDeleteDeviceTarget] = useState<DeviceRow | null>(null);
  const [deleteDeviceAssetToo, setDeleteDeviceAssetToo] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [q, setQ] = useState("");
  const [role, setRole] = useState("all");
  const [envFilter, setEnvFilter] = useState("all");
  const [ipStatus, setIpStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const environments = useQuery({
    queryKey: ["reference", "environments"],
    queryFn: () => api.get<{ data: ReferenceItem[] }>("/reference/environments"),
    staleTime: 5 * 60_000,
  });
  const locations = useQuery({
    queryKey: ["reference", "locations"],
    queryFn: () => api.get<{ data: ReferenceItem[] }>("/reference/locations"),
    staleTime: 5 * 60_000,
  });

  const devices = useQuery({
    queryKey: ["network-devices", q, role, envFilter],
    queryFn: () =>
      api.get<ListResponse<DeviceRow>>("/network/devices", {
        pageSize: 200,
        q: q || undefined,
        deviceRole: role === "all" ? undefined : role,
        environmentId: envFilter === "all" ? undefined : envFilter,
      }),
    enabled: tab === "devices",
  });

  const vlans = useQuery({
    queryKey: ["network-vlans"],
    queryFn: () => api.get<{ data: AnyRecord[] }>("/network/vlans"),
    enabled: tab === "vlans" || subnetModal,
  });

  const subnets = useQuery({
    queryKey: ["network-subnets"],
    queryFn: () => api.get<{ data: AnyRecord[] }>("/network/subnets"),
    enabled: tab === "subnets" || ipModal,
  });

  const ips = useQuery({
    queryKey: ["network-ips", q, ipStatus, page, pageSize],
    queryFn: () =>
      api.get<ListResponse<IpRow>>("/network/ip-addresses", {
        page,
        pageSize,
        q: q || undefined,
        assignmentStatus: ipStatus === "all" ? undefined : ipStatus,
      }),
    enabled: tab === "ip-addresses",
  });

  const assets = useQuery({
    queryKey: ["assets", "lookup"],
    queryFn: () => api.get<{ data: Array<{ id: string; hostname: string; displayName: string | null }> }>("/assets/lookup"),
    enabled: Boolean(assignTarget) || ipModal,
  });

  useEffect(() => {
    if (searchParams.get("new") === "1" && hasPermission("network:write")) {
      setDeviceModal(true);
      searchParams.delete("new");
      setSearchParams(searchParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["network-devices"] }),
      queryClient.invalidateQueries({ queryKey: ["network-vlans"] }),
      queryClient.invalidateQueries({ queryKey: ["network-subnets"] }),
      queryClient.invalidateQueries({ queryKey: ["network-ips"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  };

  const removeDevice = useMutation({
    mutationFn: (device: DeviceRow) =>
      api.delete(`/network/devices/${device.id}?deleteAsset=${deleteDeviceAssetToo}`),
    onSuccess: async () => {
      toast.success("Device removed");
      setDeleteDeviceTarget(null);
      await refreshAll();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const removeVlan = useMutation({
    mutationFn: (id: string) => api.delete(`/network/vlans/${id}`),
    onSuccess: async () => { toast.success("VLAN removed"); await refreshAll(); },
    onError: (error: Error) => toast.error(error.message),
  });
  const removeSubnet = useMutation({
    mutationFn: (id: string) => api.delete(`/network/subnets/${id}`),
    onSuccess: async () => { toast.success("Subnet removed"); await refreshAll(); },
    onError: (error: Error) => toast.error(error.message),
  });
  const removeIp = useMutation({
    mutationFn: (id: string) => api.delete(`/network/ip-addresses/${id}`),
    onSuccess: async () => { toast.success("IP address removed"); await refreshAll(); },
    onError: (error: Error) => toast.error(error.message),
  });
  const releaseIp = useMutation({
    mutationFn: (id: string) => api.post(`/network/ip-addresses/${id}/release`),
    onSuccess: async () => { toast.success("IP released"); await refreshAll(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const submit = async (event: React.FormEvent<HTMLFormElement>, endpoint: string, onDone: () => void) => {
    event.preventDefault();
    setError(null);
    try {
      await api.post(endpoint, formToPayload(event.currentTarget));
      await refreshAll();
      toast.success("Saved");
      onDone();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save");
    }
  };

  const ipColumns: Array<Column<IpRow>> = [
    { key: "address", header: "IP address", render: (ip) => <span className="font-mono text-xs font-medium text-slate-900">{ip.address}</span> },
    { key: "subnet", header: "Subnet", render: (ip) => <span className="text-xs text-slate-600">{ip.subnet?.cidr ?? "—"}</span> },
    { key: "vlan", header: "VLAN", render: (ip) => <span className="text-xs text-slate-600">{ip.vlan ? `${ip.vlan.vlanId} · ${ip.vlan.name}` : "—"}</span> },
    { key: "assignmentStatus", header: "Status", render: (ip) => <StatusBadge status={ip.assignmentStatus} /> },
    {
      key: "asset",
      header: "Assigned to",
      render: (ip) =>
        ip.asset ? (
          <Link to={`/assets/${ip.asset.id}`} className="text-xs font-medium text-brand-600 hover:underline">
            {ip.asset.displayName ?? ip.asset.hostname}
          </Link>
        ) : (
          <span className="text-xs text-slate-400">Unassigned</span>
        ),
    },
    { key: "hostname", header: "Hostname", render: (ip) => <span className="text-xs text-slate-600">{ip.hostname ?? "—"}</span> },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (ip) => (
        <div className="flex justify-end gap-1">
          {hasPermission("network:write") ? (
            ip.asset ? (
              <Button variant="ghost" size="xs" onClick={() => releaseIp.mutate(ip.id)}>Release</Button>
            ) : (
              <Button variant="ghost" size="xs" onClick={() => setAssignTarget(ip)}>Assign</Button>
            )
          ) : null}
          {hasPermission("network:delete") ? (
            <Button variant="ghost" size="icon-sm" onClick={() => removeIp.mutate(ip.id)} aria-label="Delete IP">
              <Trash2 className="h-3.5 w-3.5 text-slate-400" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const switchTab = (value: string) => {
    setTab(value);
    setQ("");
    setPage(1);
    searchParams.set("tab", value);
    setSearchParams(searchParams, { replace: true });
  };

  const exportTarget =
    tab === "vlans"
      ? { path: "/export/vlans", query: { q: q || undefined } }
      : tab === "subnets"
        ? { path: "/export/subnets", query: { q: q || undefined } }
        : tab === "ip-addresses"
          ? {
              path: "/export/ip-addresses",
              query: { q: q || undefined, assignmentStatus: ipStatus === "all" ? undefined : ipStatus },
            }
          : {
              path: "/export/network-devices",
              query: {
                q: q || undefined,
                deviceRole: role === "all" ? undefined : role,
                environmentId: envFilter === "all" ? undefined : envFilter,
              },
            };

  return (
    <div>
      <PageHeader
        title="Network"
        description="Switches, routers, firewalls, VLANs, subnets and IP address management with duplicate-assignment protection."
        breadcrumbs={[{ label: "Inventory" }, { label: "Network" }]}
        actions={
          <>
            <ExportMenu path={exportTarget.path} query={exportTarget.query} />
            {hasPermission("network:write") ? (
              <>
                {tab === "devices" ? <Button variant="primary" size="sm" onClick={() => setDeviceModal(true)}><Plus className="h-3.5 w-3.5" /> New device</Button> : null}
                {tab === "vlans" ? <Button variant="primary" size="sm" onClick={() => setVlanModal(true)}><Plus className="h-3.5 w-3.5" /> New VLAN</Button> : null}
                {tab === "subnets" ? <Button variant="primary" size="sm" onClick={() => setSubnetModal(true)}><Plus className="h-3.5 w-3.5" /> New subnet</Button> : null}
                {tab === "ip-addresses" ? <Button variant="primary" size="sm" onClick={() => setIpModal(true)}><Plus className="h-3.5 w-3.5" /> New IP address</Button> : null}
              </>
            ) : null}
          </>
        }
      />

      <Tabs value={tab} onValueChange={switchTab}>
        <TabsList>
          <TabsTrigger value="devices">Devices</TabsTrigger>
          <TabsTrigger value="vlans">VLANs</TabsTrigger>
          <TabsTrigger value="subnets">Subnets</TabsTrigger>
          <TabsTrigger value="ip-addresses">IP Addresses</TabsTrigger>
        </TabsList>

        <TabsContent value="devices">
          <FilterBar className="mb-3">
            <SearchInput value={q} onChange={setQ} placeholder="Search hostname, IP, vendor, serial…" className="w-full sm:w-72" />
            <FilterSelect value={role} onValueChange={setRole} placeholder="All roles" options={["switch", "router", "firewall", "load_balancer", "other"].map((value) => ({ value, label: humanize(value) }))} />
            <FilterSelect value={envFilter} onValueChange={setEnvFilter} placeholder="All environments" options={(environments.data?.data ?? []).map((environment) => ({ value: environment.id, label: environment.name }))} />
          </FilterBar>

          <DataTable
            columns={[
              {
                key: "hostname",
                header: "Device",
                render: (device) => (
                  <div>
                    {device.asset ? (
                      <Link to={`/assets/${device.asset.id}`} className="font-medium text-slate-900 hover:text-brand-600 hover:underline">
                        {device.hostname ?? device.asset.hostname}
                      </Link>
                    ) : (
                      <span className="font-medium text-slate-900">{device.hostname ?? "—"}</span>
                    )}
                    <p className="text-[11px] text-slate-400">{device.vendor ?? "—"}{device.model ? ` · ${device.model}` : ""}</p>
                  </div>
                ),
              },
              { key: "deviceRole", header: "Role", render: (device) => <StatusBadge status={device.deviceRole} /> },
              { key: "managementIp", header: "Management IP", render: (device) => <span className="font-mono text-xs text-slate-600">{device.managementIp ?? "—"}</span> },
              { key: "firmware", header: "Firmware", render: (device) => <span className="text-xs text-slate-600">{device.firmware ?? "—"}</span> },
              { key: "serialNumber", header: "Serial", render: (device) => <span className="font-mono text-[11px] text-slate-500">{device.serialNumber ?? "—"}</span> },
              { key: "environment", header: "Environment", render: (device) => <span className="text-xs text-slate-600">{device.environment?.name ?? "—"}</span> },
              {
                key: "actions",
                header: "",
                align: "right",
                render: (device) =>
                  hasPermission("network:delete") ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => { setDeleteDeviceAssetToo(true); setDeleteDeviceTarget(device); }}
                      aria-label="Delete device"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                    </Button>
                  ) : null,
              },
            ]}
            rows={devices.data?.data ?? []}
            getRowId={(device) => device.id}
            loading={devices.isLoading}
            error={devices.error as Error | null}
            onRetry={() => void devices.refetch()}
            emptyTitle="No network devices"
            emptyDescription="Register switches, routers and firewalls to track firmware, ports and connectivity."
            emptyIcon={Network}
            emptyAction={hasPermission("network:write") ? <Button variant="primary" size="sm" onClick={() => setDeviceModal(true)}><Plus className="h-3.5 w-3.5" /> New device</Button> : undefined}
          />
        </TabsContent>

        <TabsContent value="vlans">
          <div className="surface overflow-hidden">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className="table-header">{["VLAN", "Name", "Environment", "Subnets", "IPs", "Interfaces", ""].map((header) => <th key={header} className="px-3 py-2 font-semibold">{header}</th>)}</tr></thead>
              <tbody>
                {(vlans.data?.data ?? []).map((vlan) => (
                  <tr key={String(vlan.id)}>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs font-semibold text-slate-900">{String(vlan.vlanId)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-700">{String(vlan.name)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{String((vlan.environment as AnyRecord | null)?.name ?? "—")}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{String((vlan._count as AnyRecord)?.subnets ?? 0)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{String((vlan._count as AnyRecord)?.ipAddresses ?? 0)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{String((vlan._count as AnyRecord)?.interfaces ?? 0)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-right">
                      {hasPermission("network:delete") ? (
                        <Button variant="ghost" size="icon-sm" onClick={() => removeVlan.mutate(String(vlan.id))} aria-label="Delete VLAN">
                          <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {(vlans.data?.data ?? []).length === 0 ? <tr><td colSpan={7} className="px-3 py-8 text-center text-xs text-slate-500">No VLANs defined.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="subnets">
          <div className="surface overflow-hidden">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr className="table-header">{["CIDR", "Name", "Gateway", "VLAN", "Environment", "IPs", ""].map((header) => <th key={header} className="px-3 py-2 font-semibold">{header}</th>)}</tr></thead>
              <tbody>
                {(subnets.data?.data ?? []).map((subnet) => (
                  <tr key={String(subnet.id)}>
                    <td className="border-b border-slate-100 px-3 py-2 font-mono text-xs text-slate-900">{String(subnet.cidr)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-700">{String(subnet.name)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 font-mono text-xs text-slate-600">{String(subnet.gateway ?? "—")}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{String((subnet.vlan as AnyRecord | null)?.vlanId ?? "—")}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{String((subnet.environment as AnyRecord | null)?.name ?? "—")}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{String((subnet._count as AnyRecord)?.ipAddresses ?? 0)}</td>
                    <td className="border-b border-slate-100 px-3 py-2 text-right">
                      {hasPermission("network:delete") ? (
                        <Button variant="ghost" size="icon-sm" onClick={() => removeSubnet.mutate(String(subnet.id))} aria-label="Delete subnet">
                          <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {(subnets.data?.data ?? []).length === 0 ? <tr><td colSpan={7} className="px-3 py-8 text-center text-xs text-slate-500">No subnets defined.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="ip-addresses">
          <FilterBar className="mb-3">
            <SearchInput value={q} onChange={(value) => { setQ(value); setPage(1); }} placeholder="Search address, hostname or asset…" className="w-full sm:w-72" />
            <FilterSelect value={ipStatus} onValueChange={(value) => { setIpStatus(value); setPage(1); }} placeholder="All statuses" options={["available", "reserved", "assigned", "dhcp", "unknown"].map((value) => ({ value, label: humanize(value) }))} />
          </FilterBar>
          <DataTable
            columns={ipColumns}
            rows={ips.data?.data ?? []}
            getRowId={(ip) => ip.id}
            loading={ips.isLoading}
            error={ips.error as Error | null}
            onRetry={() => void ips.refetch()}
            emptyTitle="No IP addresses"
            emptyDescription="Create IP records or import an IP inventory to manage allocation."
            footer={
              ips.data?.meta ? (
                <TableFooter page={ips.data.meta.page} pageSize={ips.data.meta.pageSize} total={ips.data.meta.total} totalPages={ips.data.meta.totalPages} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
              ) : null
            }
          />
        </TabsContent>
      </Tabs>

      <Modal open={deviceModal} onOpenChange={setDeviceModal} title="New network device" description="A linked asset record is created automatically." footer={<><Button variant="outline" onClick={() => setDeviceModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="device-form">Create device</Button></>}>
        <form id="device-form" onSubmit={(event) => void submit(event, "/network/devices", () => setDeviceModal(false))} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Hostname" required><Input name="hostname" required placeholder="sw-core-01.example.com" /></Field>
            <Field label="Management IP"><Input name="managementIp" placeholder="10.0.0.2" /></Field>
            <Field label="Vendor"><Input name="vendor" placeholder="Cisco" /></Field>
            <Field label="Model"><Input name="model" /></Field>
            <Field label="Serial number"><Input name="serialNumber" /></Field>
            <Field label="Firmware"><Input name="firmware" /></Field>
            <Field label="Device role">
              <NativeSelect name="deviceRole" defaultValue="switch">
                {["switch", "router", "firewall", "load_balancer", "other"].map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Port count"><Input name="portCount" type="number" min={0} /></Field>
            <Field label="Environment">
              <NativeSelect name="environmentId" defaultValue="">
                <option value="">Unassigned</option>
                {(environments.data?.data ?? []).map((environment) => <option key={environment.id} value={environment.id}>{environment.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Location">
              <NativeSelect name="locationId" defaultValue="">
                <option value="">Unassigned</option>
                {(locations.data?.data ?? []).map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
              </NativeSelect>
            </Field>
          </div>
        </form>
      </Modal>

      <Modal open={vlanModal} onOpenChange={setVlanModal} title="New VLAN" footer={<><Button variant="outline" onClick={() => setVlanModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="vlan-form">Create VLAN</Button></>}>
        <form id="vlan-form" onSubmit={(event) => void submit(event, "/network/vlans", () => setVlanModal(false))} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="VLAN ID" required><Input name="vlanId" type="number" min={1} max={4094} required /></Field>
            <Field label="Name" required><Input name="name" required /></Field>
            <Field label="Environment">
              <NativeSelect name="environmentId" defaultValue="">
                <option value="">Unassigned</option>
                {(environments.data?.data ?? []).map((environment) => <option key={environment.id} value={environment.id}>{environment.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Description"><Input name="description" /></Field>
          </div>
        </form>
      </Modal>

      <Modal open={subnetModal} onOpenChange={setSubnetModal} title="New subnet" description="CIDR blocks are validated and network/broadcast addresses are calculated automatically." footer={<><Button variant="outline" onClick={() => setSubnetModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="subnet-form">Create subnet</Button></>}>
        <form id="subnet-form" onSubmit={(event) => void submit(event, "/network/subnets", () => setSubnetModal(false))} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="CIDR" required><Input name="cidr" required placeholder="10.10.30.0/24" /></Field>
            <Field label="Name" required><Input name="name" required placeholder="PROD-APP-30" /></Field>
            <Field label="Gateway"><Input name="gateway" placeholder="10.10.30.1" /></Field>
            <Field label="VLAN">
              <NativeSelect name="vlanId" defaultValue="">
                <option value="">Unassigned</option>
                {(vlans.data?.data ?? []).map((vlan) => <option key={String(vlan.id)} value={String(vlan.id)}>{String(vlan.vlanId)} · {String(vlan.name)}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Environment">
              <NativeSelect name="environmentId" defaultValue="">
                <option value="">Unassigned</option>
                {(environments.data?.data ?? []).map((environment) => <option key={environment.id} value={environment.id}>{environment.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Description"><Input name="description" /></Field>
          </div>
        </form>
      </Modal>

      <Modal open={ipModal} onOpenChange={setIpModal} title="New IP address" description="Addresses are validated against the selected subnet and duplicates are rejected." footer={<><Button variant="outline" onClick={() => setIpModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="ip-form">Create IP address</Button></>}>
        <form id="ip-form" onSubmit={(event) => void submit(event, "/network/ip-addresses", () => setIpModal(false))} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="IP address" required><Input name="address" required placeholder="10.10.30.40" /></Field>
            <Field label="Subnet">
              <NativeSelect name="subnetId" defaultValue="">
                <option value="">Unassigned</option>
                {(subnets.data?.data ?? []).map((subnet) => <option key={String(subnet.id)} value={String(subnet.id)}>{String(subnet.cidr)}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Hostname"><Input name="hostname" /></Field>
            <Field label="Status">
              <NativeSelect name="assignmentStatus" defaultValue="available">
                {["available", "reserved", "assigned", "dhcp", "unknown"].map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Assigned asset">
              <NativeSelect name="assetId" defaultValue="">
                <option value="">Unassigned</option>
                {(assets.data?.data ?? []).map((asset) => <option key={asset.id} value={asset.id}>{asset.hostname}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Notes"><Input name="notes" /></Field>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(assignTarget)} onOpenChange={(open) => !open && setAssignTarget(null)} title="Assign IP address" description={assignTarget ? `Assign ${assignTarget.address} to an asset.` : ""} footer={<><Button variant="outline" onClick={() => setAssignTarget(null)}>Cancel</Button><Button variant="primary" type="submit" form="assign-form">Assign</Button></>}>
        <form
          id="assign-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!assignTarget) return;
            setError(null);
            try {
              const payload = formToPayload(event.currentTarget);
              await api.post(`/network/ip-addresses/${assignTarget.id}/assign`, { ...payload, assignmentStatus: "assigned" });
              toast.success("IP address assigned");
              await refreshAll();
              setAssignTarget(null);
            } catch (caught) {
              setError(caught instanceof Error ? caught.message : "Unable to assign the address");
            }
          }}
          className="space-y-3"
        >
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <Field label="Asset" required>
            <NativeSelect name="assetId" required defaultValue="">
              <option value="" disabled>Select asset</option>
              {(assets.data?.data ?? []).map((asset) => <option key={asset.id} value={asset.id}>{asset.hostname}{asset.displayName ? ` — ${asset.displayName}` : ""}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Hostname override"><Input name="hostname" defaultValue={assignTarget?.hostname ?? ""} /></Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteDeviceTarget)}
        onOpenChange={(open) => { if (!open) { setDeleteDeviceTarget(null); setDeleteDeviceAssetToo(true); } }}
        title="Remove this network device?"
        description={
          deleteDeviceTarget
            ? `${deleteDeviceTarget.hostname ?? deleteDeviceTarget.managementIp ?? "This device"} will be hidden from the network inventory.`
            : ""
        }
        confirmLabel="Remove"
        destructive
        loading={removeDevice.isPending}
        onConfirm={() => deleteDeviceTarget && removeDevice.mutate(deleteDeviceTarget)}
      >
        <label className="flex items-start gap-2 text-xs text-slate-600">
          <Checkbox
            checked={deleteDeviceAssetToo}
            onCheckedChange={(checked) => setDeleteDeviceAssetToo(checked === true)}
            className="mt-0.5"
          />
          <span>
            Also remove the linked asset from inventory
            <span className="block text-[11px] text-slate-400">
              Uncheck to keep the asset if it is maintained independently.
            </span>
          </span>
        </label>
      </ConfirmDialog>

      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400">
        <Network className="h-3 w-3" /> Duplicate IP protection is scoped per subnet. Capacity and utilisation are calculated from live records.
      </p>
    </div>
  );
}
