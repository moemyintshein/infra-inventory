import { describe, expect, it } from "vitest";
import type { Integration } from "@prisma/client";
import { powerStoreProvider } from "../../src/modules/discovery/providers/storage";
import type { DiscoveryContext } from "../../src/modules/discovery/types";

function integration(config: Record<string, unknown>): Integration {
  return {
    id: "00000000-0000-7000-8000-000000000020",
    name: "powerstore-prod",
    type: "storage_powerstore",
    endpoint: "https://powerstore.example.com",
    config,
    isEnabled: true,
    deletedAt: null,
  } as unknown as Integration;
}

function context(config: Record<string, unknown>): DiscoveryContext {
  return {
    job: { id: "00000000-0000-7000-8000-000000000021", mode: "full" },
    integration: integration(config),
    credential: { username: "svc", secret: "secret", type: "password" },
    signal: new AbortController().signal,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined } as never,
    isCancelled: async () => false,
  };
}

describe("Dell storage provider", () => {
  it("normalises a static inventory document", async () => {
    const records = await powerStoreProvider.discover(
      context({
        environmentName: "Production",
        inventory: {
          systems: [
            {
              id: "system-1",
              name: "PowerStore 5000T",
              model: "PowerStore 5000T",
              serialNumber: "PS-SERIAL-1",
              managementIp: "192.0.2.60",
              firmwareVersion: "4.2.0",
              totalBytes: 1000,
              usedBytes: 400,
              health: "ok",
              pools: [{ id: "pool-1", name: "Pool-1", totalBytes: 1000, usedBytes: 400, health: "ok" }],
              volumes: [{ id: "vol-1", name: "Vol-1", poolName: "Pool-1", capacity: 500, used: 100, lun: "1" }],
            },
          ],
        },
      }),
    );

    expect(records).toHaveLength(1);
    expect(records[0]?.assetTypeSlug).toBe("storage_system");
    expect(records[0]?.storage?.vendor).toBe("Dell");
    expect(records[0]?.storage?.adapter).toBe("powerstore");
    expect(records[0]?.storage?.healthStatus).toBe("healthy");
    expect(records[0]?.storage?.pools?.[0]?.name).toBe("Pool-1");
    expect(records[0]?.storage?.volumes?.[0]?.capacityBytes).toBe(500);
  });

  it("requires an endpoint unless a static inventory is configured", () => {
    const invalid = { ...integration({}), endpoint: null } as unknown as Integration;
    expect(() => powerStoreProvider.validate(invalid)).toThrow("endpoint");
  });
});
