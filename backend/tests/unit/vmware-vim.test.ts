import { afterEach, describe, expect, it, vi } from "vitest";
import type { Integration } from "@prisma/client";
import { openSoapSession, parseHostProperties, retrieveHostHardware } from "../../src/modules/discovery/providers/vmware-vim";
import type { DiscoveryContext } from "../../src/modules/discovery/types";

const integration = {
  id: "00000000-0000-7000-8000-000000000010",
  name: "vcenter-prod",
  type: "vmware",
  endpoint: "https://vcenter.example.com",
  config: {},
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

afterEach(() => {
  vi.unstubAllGlobals();
});

const RESPONSE = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <RetrievePropertiesExResponse xmlns="urn:vim25">
      <returnval>
        <objects>
          <obj type="HostSystem">host-11</obj>
          <propSet><name>name</name><val xsi:type="xsd:string">esxi-01</val></propSet>
          <propSet><name>summary.hardware.numCpuCores</name><val xsi:type="xsd:int">16</val></propSet>
          <propSet><name>summary.hardware.numCpuThreads</name><val xsi:type="xsd:int">32</val></propSet>
          <propSet><name>summary.hardware.memorySize</name><val xsi:type="xsd:long">68719476736</val></propSet>
          <propSet><name>summary.hardware.cpuModel</name><val xsi:type="xsd:string">Intel Xeon Silver 4314</val></propSet>
          <propSet><name>config.product.version</name><val xsi:type="xsd:string">7.0.3</val></propSet>
          <propSet><name>config.product.build</name><val xsi:type="xsd:string">21930508</val></propSet>
        </objects>
        <objects>
          <obj type="HostSystem">host-12</obj>
          <propSet><name>name</name><val xsi:type="xsd:string">esxi-02</val></propSet>
          <propSet><name>summary.hardware.vendor</name><val xsi:type="xsd:string">HPE</val></propSet>
          <propSet><name>summary.hardware.numCpuCores</name></propSet>
        </objects>
      </returnval>
    </RetrievePropertiesExResponse>
  </soapenv:Body>
</soapenv:Envelope>`;

describe("vmware-vim", () => {
  it("parses host property sets from a RetrievePropertiesEx response", () => {
    const hardware = parseHostProperties(RESPONSE);

    expect(hardware.get("host-11")).toMatchObject({
      name: "esxi-01",
      cpuCores: 16,
      cpuThreads: 32,
      memoryBytes: 68_719_476_736,
      cpuModel: "Intel Xeon Silver 4314",
      version: "7.0.3",
      buildNumber: "21930508",
    });
    expect(hardware.get("host-12")?.manufacturer).toBe("HPE");
    expect(hardware.get("host-12")?.cpuCores).toBeNull();
  });

  it("reads continuation pages until no token is returned", async () => {
    const responses = [
      `<Envelope><Body><RetrievePropertiesExResponse><returnval>
        <objects><obj type="HostSystem">host-11</obj><propSet><name>summary.hardware.numCpuCores</name><val>16</val></propSet></objects>
        <token>next-page</token>
      </returnval></RetrievePropertiesExResponse></Body></Envelope>`,
      `<Envelope><Body><ContinueRetrievePropertiesExResponse><returnval>
        <objects><obj type="HostSystem">host-11</obj><propSet><name>summary.hardware.memorySize</name><val>68719476736</val></propSet></objects>
      </returnval></ContinueRetrievePropertiesExResponse></Body></Envelope>`,
    ];
    const bodies: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
        bodies.push(String(init?.body ?? ""));
        return new Response(responses.shift() ?? "<Envelope/>", { status: 200 });
      }),
    );

    const hardware = await retrieveHostHardware(
      context(),
      "https://vcenter.example.com",
      { cookie: "vmware_soap_session=abc", close: async () => undefined },
      ["host-11", "host-12", "host-11"],
    );

    expect(hardware.get("host-11")).toMatchObject({ cpuCores: 16, memoryBytes: 68_719_476_736 });
    expect(bodies[0]).toContain("RetrievePropertiesEx");
    expect(bodies[0].match(/<objectSet>/g)).toHaveLength(2);
    expect(bodies[1]).toContain("<token>next-page</token>");
    expect(bodies).toHaveLength(2);
  });

  it("uses an existing session token for SOAP without logging in", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const session = await openSoapSession(
      context({ credential: { username: null, secret: "token-123", type: "token" } }),
      "https://vcenter.example.com",
    );

    expect(session?.cookie).toBe('vmware_soap_session="token-123"');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails login with the fault message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response("<soapenv:Fault><faultstring>incorrect user name or password</faultstring></soapenv:Fault>", {
          status: 500,
        }),
      ),
    );

    await expect(openSoapSession(context(), "https://vcenter.example.com")).rejects.toThrow("incorrect user name or password");
  });
});
