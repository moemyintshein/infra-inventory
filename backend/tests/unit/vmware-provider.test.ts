import { afterEach, describe, expect, it, vi } from "vitest";
import type { Integration } from "@prisma/client";
import { vmwareProvider } from "../../src/modules/discovery/providers/vmware";
import type { DiscoveryContext } from "../../src/modules/discovery/types";

const integration = {
  id: "00000000-0000-7000-8000-000000000010",
  name: "vcenter-prod",
  type: "vmware",
  endpoint: "https://vcenter.example.com",
  config: { environmentName: "Production" },
  isEnabled: true,
  deletedAt: null,
} as unknown as Integration;

function context(overrides: Partial<DiscoveryContext> = {}): DiscoveryContext {
  return {
    job: { id: "00000000-0000-7000-8000-000000000011", mode: "full" },
    integration,
    credential: { username: "svc@vsphere.local", secret: "secret", type: "password" },
    signal: new AbortController().signal,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never,
    isCancelled: async () => false,
    ...overrides,
  };
}

function json(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

function xml(body: string, init?: ResponseInit): Response {
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/xml" },
    ...init,
  });
}

const HOST_XML = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <RetrievePropertiesExResponse xmlns="urn:vim25">
      <returnval>
        <objects>
          <obj type="HostSystem">host-11</obj>
          <propSet><name>name</name><val xsi:type="xsd:string">esxi-prod-01</val></propSet>
          <propSet><name>summary.hardware.vendor</name><val xsi:type="xsd:string">Dell Inc.</val></propSet>
          <propSet><name>summary.hardware.model</name><val xsi:type="xsd:string">PowerEdge R650</val></propSet>
          <propSet><name>summary.hardware.cpuModel</name><val xsi:type="xsd:string">Intel Xeon Gold 6338</val></propSet>
          <propSet><name>summary.hardware.numCpuCores</name><val xsi:type="xsd:int">32</val></propSet>
          <propSet><name>summary.hardware.numCpuThreads</name><val xsi:type="xsd:int">64</val></propSet>
          <propSet><name>summary.hardware.memorySize</name><val xsi:type="xsd:long">137438953472</val></propSet>
          <propSet><name>config.product.version</name><val xsi:type="xsd:string">8.0.3</val></propSet>
          <propSet><name>config.product.build</name><val xsi:type="xsd:string">24022510</val></propSet>
        </objects>
      </returnval>
    </RetrievePropertiesExResponse>
  </soapenv:Body>
</soapenv:Envelope>`;

function vcenterFetch(onSoap?: (body: string) => Response): ReturnType<typeof vi.fn> {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const headers = (init?.headers ?? {}) as Record<string, string>;

    if (url.pathname === "/sdk") {
      const body = String(init?.body ?? "");
      if (onSoap) return onSoap(body);
      if (body.includes("<Login")) {
        return xml("<LoginResponse/>", {
          headers: { "set-cookie": 'vmware_soap_session="soap-session-1"; Path=/; HttpOnly; Secure', "content-type": "text/xml" },
        });
      }
      if (body.includes("<RetrievePropertiesEx")) {
        expect(headers.cookie).toBe('vmware_soap_session="soap-session-1"');
        expect(body).toContain("summary.hardware.numCpuCores");
        return xml(HOST_XML);
      }
      if (body.includes("<Logout")) return xml("<LogoutResponse/>");
      return new Response(null, { status: 400 });
    }

    if (url.pathname === "/api/session" && method === "POST") {
      return new Response(null, { status: 201, headers: { "vmware-api-session-id": "session-1" } });
    }
    if (url.pathname === "/api/session" && method === "DELETE") return new Response(null, { status: 204 });

    expect(headers["vmware-api-session-id"]).toBe("session-1");

    switch (url.pathname) {
      case "/api/vcenter/system/version":
        return json({ version: "8.0.3", build: "24022510" });
      case "/api/vcenter/datacenter":
        return json([{ datacenter: "datacenter-1", name: "DC1" }]);
      case "/api/vcenter/cluster":
        return json([{ cluster: "domain-c1", name: "PROD-CLUSTER", datacenter: "datacenter-1" }]);
      case "/api/vcenter/datastore":
        return json([{ datastore: "datastore-1", name: "DS-PROD-01", type: "VMFS", capacity: 1000, free_space: 400 }]);
      case "/api/vcenter/host":
        if (url.searchParams.has("clusters")) {
          expect(url.searchParams.get("clusters")).toBe("domain-c1");
          return json([{ host: "host-11", name: "esxi-prod-01", connection_state: "CONNECTED" }]);
        }
        // The provider also asks for datacenter-scoped hosts to find standalone
        // ESXi hosts. host-11 is already covered by the cluster query, so it is
        // filtered out and no extra VM call is made.
        expect(url.searchParams.get("datacenters")).toBe("datacenter-1");
        return json([{ host: "host-11", name: "esxi-prod-01", connection_state: "CONNECTED" }]);
      case "/api/vcenter/vm":
        if (url.searchParams.has("clusters")) {
          expect(url.searchParams.get("clusters")).toBe("domain-c1");
          return json([{ vm: "vm-101", name: "app-01", power_state: "POWERED_ON", cpu_count: 8, memory_size_MiB: 16384 }]);
        }
        expect(url.searchParams.get("hosts")).toBe("host-11");
        return json([]);
      case "/api/vcenter/vm/vm-101":
        return json({
          vm: "vm-101",
          name: "app-01",
          power_state: "POWERED_ON",
          cpu_count: 8,
          memory_size_MiB: 16384,
          cluster: "domain-c1",
          host: "host-11",
          bios_uuid: "bios-101",
          instance_uuid: "instance-101",
          guest_OS: "Ubuntu Linux (64-bit)",
          datastores: ["datastore-1"],
          disks: { "2000": { capacity: 1000 }, "2001": { capacity: 500 } },
        });
      case "/api/vcenter/vm/vm-101/guest/identity":
        return json({ name: "app-01", host_name: "app-01.example.com", ip_address: "192.0.2.50" });
      case "/api/vcenter/vm/vm-101/guest/disk":
        return json({ "0": { capacity: 1000, free_space: 400 }, "1": { capacity: 500, free_space: 200 } });
      default:
        return new Response(null, { status: 404 });
    }
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("VMware vSphere provider", () => {
  it("discovers datacenters, clusters, hosts, VMs and datastores", async () => {
    vi.stubGlobal("fetch", vcenterFetch());

    const records = await vmwareProvider.discover(context());
    const vcenter = records.find((record) => record.assetTypeSlug === "vcenter");
    const datacenter = records.find((record) => record.assetTypeSlug === "datacenter");
    const cluster = records.find((record) => record.assetTypeSlug === "cluster");
    const hypervisor = records.find((record) => record.assetTypeSlug === "hypervisor");
    const vm = records.find((record) => record.assetTypeSlug === "virtual_machine");
    const datastore = records.find((record) => record.assetTypeSlug === "datastore");

    expect(records).toHaveLength(6);
    expect(vcenter?.vmware?.entity).toBe("vcenter");
    expect(datacenter?.vmware?.datacenter?.externalId).toBe("datacenter-1");
    expect(cluster?.vmware?.cluster?.externalId).toBe("domain-c1");
    expect(hypervisor?.vmware?.hypervisor?.externalId).toBe("host-11");
    expect(hypervisor?.vmware?.cluster?.externalId).toBe("domain-c1");
    expect(vm?.hostname).toBe("app-01.example.com");
    expect(vm?.fields.diskBytes).toBe(1500);
    expect(vm?.vmware?.virtualMachine?.provisionedDiskBytes).toBe(1500);
    expect(vm?.vmware?.virtualMachine?.usedDiskBytes).toBe(900);
    expect(vm?.vmware?.virtualMachine?.instanceUuid).toBe("instance-101");
    expect(vm?.vmware?.virtualMachine?.datastoreExternalIds).toEqual(["datastore-1"]);
    expect(datastore?.vmware?.datastore?.freeBytes).toBe(400);
  });

  it("populates ESXi CPU, memory and firmware from the vim (SOAP) API", async () => {
    vi.stubGlobal("fetch", vcenterFetch());

    const records = await vmwareProvider.discover(context());
    const hypervisor = records.find((record) => record.assetTypeSlug === "hypervisor");

    expect(hypervisor?.fields.cpuCores).toBe(32);
    expect(hypervisor?.fields.memoryMb).toBe(131072);
    expect(hypervisor?.fields.cpuModel).toBe("Intel Xeon Gold 6338");
    expect(hypervisor?.fields.osVersion).toBe("8.0.3");
    expect(hypervisor?.fields.manufacturer).toBe("Dell Inc.");
    expect(hypervisor?.fields.model).toBe("PowerEdge R650");
    expect(hypervisor?.vmware?.hypervisor?.cpuCores).toBe(32);
    expect(hypervisor?.vmware?.hypervisor?.memoryMb).toBe(131072);
    expect(hypervisor?.vmware?.hypervisor?.buildNumber).toBe("24022510");
  });

  it("still discovers hosts when the SOAP endpoint is unavailable", async () => {
    const logger = context().logger;
    vi.stubGlobal(
      "fetch",
      vcenterFetch(() => new Response("<soapenv:Fault><faultstring>not authorised</faultstring></soapenv:Fault>", { status: 500, headers: { "content-type": "text/xml" } })),
    );

    const records = await vmwareProvider.discover(context({ logger }));
    const hypervisor = records.find((record) => record.assetTypeSlug === "hypervisor");

    expect(hypervisor?.externalId).toBe("host-11");
    expect(hypervisor?.fields.cpuCores).toBeUndefined();
    expect(hypervisor?.fields.memoryMb).toBeUndefined();
    expect(logger.warn).toHaveBeenCalled();
  });

  it("can skip the SOAP lookup with config.fetchHostHardware=false", async () => {
    const disabled = {
      ...integration,
      config: { ...(integration.config as Record<string, unknown>), fetchHostHardware: false },
    } as unknown as Integration;
    const fetchMock = vcenterFetch(() => new Response(null, { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);

    const records = await vmwareProvider.discover(context({ integration: disabled }));
    const hypervisor = records.find((record) => record.assetTypeSlug === "hypervisor");

    expect(hypervisor?.externalId).toBe("host-11");
    expect(fetchMock.mock.calls.some(([input]) => new URL(String(input)).pathname === "/sdk")).toBe(false);
  });

  it("requires a vCenter endpoint", () => {
    const invalid = { ...integration, endpoint: null } as unknown as Integration;
    expect(() => vmwareProvider.validate(invalid)).toThrow("endpoint");
  });
});
