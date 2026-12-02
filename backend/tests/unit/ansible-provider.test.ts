import { afterEach, describe, expect, it, vi } from "vitest";
import type { Integration } from "@prisma/client";
import { ansibleProvider } from "../../src/modules/discovery/providers/ansible";
import type { DiscoveryContext } from "../../src/modules/discovery/types";

const integration = {
  id: "00000000-0000-7000-8000-000000000001",
  name: "awx-prod",
  type: "ansible",
  endpoint: "https://awx.example.com",
  config: { jobTemplateId: 12, inventoryId: 3, limit: "linux" },
  isEnabled: true,
  deletedAt: null,
} as unknown as Integration;

function context(overrides: Partial<DiscoveryContext> = {}): DiscoveryContext {
  return {
    job: { id: "00000000-0000-7000-8000-000000000002", mode: "full" },
    integration,
    credential: { username: null, secret: "awx-token", type: "token" },
    signal: new AbortController().signal,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never,
    isCancelled: async () => false,
    ...overrides,
  };
}

function response(body: unknown, status = 200): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Ansible/AWX provider", () => {
  it("launches a job template, polls it and parses the fact contract", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response({ job: 42 }, 201))
      .mockResolvedValueOnce(response({ id: 42, status: "successful" }))
      .mockResolvedValueOnce(
        response(
          JSON.stringify({
            hosts: [
              {
                hostname: "web-01.example.com",
                assetTypeSlug: "physical_server",
                fields: { serialNumber: "ABC123", ownerName: "Platform" },
                operatingSystem: { name: "Ubuntu Linux", version: "24.04" },
                interfaces: [{ name: "eth0", ipAddress: "192.0.2.20", status: "up" }],
                ports: [{ portNumber: 443, protocol: "tcp", listeningStatus: "listening" }],
              },
            ],
          }),
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const hosts = await ansibleProvider.discover(context());

    expect(hosts).toHaveLength(1);
    expect(hosts[0]?.hostname).toBe("web-01.example.com");
    expect(hosts[0]?.source).toBe("ansible");
    expect(hosts[0]?.fields.serialNumber).toBe("ABC123");
    expect(hosts[0]?.interfaces?.[0]?.ipAddress).toBe("192.0.2.20");

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://awx.example.com/api/v2/job_templates/12/launch/");
    const launchInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect((launchInit.headers as Record<string, string>).authorization).toBe("Bearer awx-token");
    expect(JSON.parse(String(launchInit.body))).toEqual({ inventory: 3, limit: "linux" });
  });

  it("rejects a job that finishes unsuccessfully", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(response({ job: 42 }, 201))
        .mockResolvedValueOnce(response({ id: 42, status: "failed" })),
    );

    await expect(ansibleProvider.discover(context())).rejects.toThrow('status "failed"');
  });

  it("cancels a running AWX job when discovery is cancelled", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response({ job: 42 }, 201))
      .mockResolvedValueOnce(response({}, 202));
    vi.stubGlobal("fetch", fetchMock);

    await expect(ansibleProvider.discover(context({ isCancelled: async () => true }))).rejects.toThrow(
      /cancelled/i,
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://awx.example.com/api/v2/jobs/42/cancel/");
  });

  it("requires a job template id", () => {
    const invalid = { ...integration, config: {} } as unknown as Integration;
    expect(() => ansibleProvider.validate(invalid)).toThrow("jobTemplateId");
  });
});
