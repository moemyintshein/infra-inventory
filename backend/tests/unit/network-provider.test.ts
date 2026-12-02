import { afterEach, describe, expect, it, vi } from "vitest";
import type { Integration } from "@prisma/client";

vi.mock("net-snmp", () => {
  const rowsFor: Record<string, Array<{ oid: string; value: unknown }>> = {
    "1.3.6.1.2.1.1.1.0": [{ oid: "1.3.6.1.2.1.1.1.0", value: "Cisco IOS XE Software, Version 17.9" }],
    "1.3.6.1.2.1.1.5.0": [{ oid: "1.3.6.1.2.1.1.5.0", value: "sw-core-01" }],
    "1.3.6.1.2.1.1.2.0": [{ oid: "1.3.6.1.2.1.1.2.0", value: "1.3.6.1.4.1.9.1.1745" }],
    "1.3.6.1.2.1.2.2.1.2": [{ oid: "1.3.6.1.2.1.2.2.1.2.1", value: "GigabitEthernet1/0/1" }],
    "1.3.6.1.2.1.2.2.1.3": [{ oid: "1.3.6.1.2.1.2.2.1.3.1", value: 6 }],
    "1.3.6.1.2.1.2.2.1.5": [{ oid: "1.3.6.1.2.1.2.2.1.5.1", value: 1_000_000_000 }],
    "1.3.6.1.2.1.2.2.1.6": [{ oid: "1.3.6.1.2.1.2.2.1.6.1", value: Buffer.from([0, 17, 34, 51, 68, 85]) }],
    "1.3.6.1.2.1.2.2.1.8": [{ oid: "1.3.6.1.2.1.2.2.1.8.1", value: 1 }],
    "1.3.6.1.2.1.4.20.1.1": [{ oid: "1.3.6.1.2.1.4.20.1.1.192.0.2.10", value: "192.0.2.10" }],
    "1.3.6.1.2.1.4.20.1.2": [{ oid: "1.3.6.1.2.1.4.20.1.2.192.0.2.10", value: 1 }],
    "1.3.6.1.2.1.17.7.1.4.3.1.1": [{ oid: "1.3.6.1.2.1.17.7.1.4.3.1.1.10", value: "USERS" }],
  };

  const session = {
    get(oids: string[], callback: (error: Error | null, varbinds: unknown[]) => void) {
      callback(null, oids.flatMap((oid) => rowsFor[oid] ?? []));
      return session;
    },
    subtree(
      oid: string,
      max: number | ((varbinds: unknown[]) => void),
      feed?: (varbinds: unknown[]) => void,
      done?: (error: Error | null) => void,
    ) {
      const feedCallback = typeof max === "function" ? max : feed!;
      const doneCallback = typeof max === "function" ? (feed as unknown as (error: Error | null) => void) : done!;
      feedCallback(rowsFor[oid] ?? []);
      doneCallback(null);
      return session;
    },
    close() {
      return undefined;
    },
  };

  return {
    Version2c: 1,
    SecurityLevel: { noAuthNoPriv: 1, authNoPriv: 2, authPriv: 3 },
    AuthProtocols: { md5: 2, sha: 3 },
    PrivProtocols: { des: 2, aes: 4 },
    createSession: () => session,
    createV3Session: () => session,
  };
});

import { networkProvider } from "../../src/modules/discovery/providers/network";

function integration(config: Record<string, unknown>): Integration {
  return {
    id: "00000000-0000-7000-8000-000000000030",
    name: "core-switches",
    type: "network",
    endpoint: null,
    config,
    isEnabled: true,
    deletedAt: null,
  } as unknown as Integration;
}

function context(config: Record<string, unknown>) {
  return {
    job: { id: "00000000-0000-7000-8000-000000000031", mode: "full" as const },
    integration: integration(config),
    credential: { username: null, secret: "public", type: "password" },
    signal: new AbortController().signal,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined } as never,
    isCancelled: async () => false,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("network discovery provider", () => {
  it("discovers a device, interfaces, IP addresses and VLANs over SNMP", async () => {
    const records = await networkProvider.discover(
      context({ protocol: "snmp", targets: ["192.0.2.1"], deviceRole: "switch", environmentName: "Production" }),
    );

    expect(records).toHaveLength(1);
    const host = records[0]!;
    expect(host.hostname).toBe("sw-core-01");
    expect(host.assetTypeSlug).toBe("network_switch");
    expect(host.network?.interfaces).toHaveLength(1);
    expect(host.network?.interfaces?.[0]).toMatchObject({
      name: "GigabitEthernet1/0/1",
      type: "ethernet",
      status: "up",
      speedMbps: 1000,
    });
    expect(host.network?.interfaces?.[0]?.ipAddress).toBe("192.0.2.10");
    expect(host.network?.vlans).toEqual([{ vlanId: 10, name: "USERS" }]);
    expect(host.ipAddresses?.[0]?.address).toBe("192.0.2.10");
  });

  it("normalises a REST inventory document", async () => {
    const records = await networkProvider.discover(
      context({
        protocol: "rest",
        inventory: {
          devices: [
            {
              hostname: "fw-edge-01",
              managementIp: "192.0.2.2",
              vendor: "Fortinet",
              model: "FortiGate 200F",
              serialNumber: "FG-SERIAL-1",
              interfaces: [{ name: "port1", ipAddress: "192.0.2.2", status: "up", vlanId: 20 }],
              vlans: [{ vlanId: 20, name: "EDGE" }],
            },
          ],
        },
      }),
    );

    expect(records).toHaveLength(1);
    expect(records[0]?.network?.hostname).toBe("fw-edge-01");
    expect(records[0]?.network?.interfaces?.[0]?.vlanId).toBe(20);
    expect(records[0]?.network?.vlans?.[0]?.name).toBe("EDGE");
  });

  it("requires SNMP targets", () => {
    expect(() => networkProvider.validate(integration({ protocol: "snmp" }))).toThrow("targets");
  });
});
