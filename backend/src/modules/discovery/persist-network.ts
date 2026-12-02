import type { Integration } from "@prisma/client";
import type { Tx } from "../../lib/prisma";
import type { DiscoveredNetworkDevice } from "./types";

async function resolveEnvironmentId(tx: Tx, name: string | null | undefined): Promise<string | null> {
  if (!name) return null;
  const environment = await tx.environment.findFirst({ where: { OR: [{ name }, { slug: name }] }, select: { id: true } });
  return environment?.id ?? null;
}

async function resolveLocationId(tx: Tx, code: string | null | undefined): Promise<string | null> {
  if (!code) return null;
  const location = await tx.location.findFirst({ where: { OR: [{ code }, { name: code }] }, select: { id: true } });
  return location?.id ?? null;
}

export async function applyNetwork(
  tx: Tx,
  _integration: Integration,
  network: DiscoveredNetworkDevice,
  assetId: string | null,
): Promise<void> {
  if (!assetId) throw new Error("Network discovery requires a linked asset");
  const existing = await tx.networkDevice.findFirst({
    where: {
      deletedAt: null,
      OR: [
        ...(assetId ? [{ assetId }] : []),
        { hostname: network.hostname },
        ...(network.managementIp ? [{ managementIp: network.managementIp }] : []),
      ],
    },
  });

  const data = {
    assetId,
    hostname: network.hostname,
    managementIp: network.managementIp ?? null,
    vendor: network.vendor ?? null,
    model: network.model ?? null,
    serialNumber: network.serialNumber ?? null,
    firmware: network.firmware ?? null,
    deviceRole: network.deviceRole ?? "switch",
    osVersion: network.osVersion ?? null,
    environmentId: await resolveEnvironmentId(tx, network.environmentName),
    locationId: await resolveLocationId(tx, network.locationCode),
    description: network.description ?? null,
    deletedAt: null,
  } as const;

  if (existing) {
    await tx.networkDevice.update({ where: { id: existing.id }, data });
  } else {
    await tx.networkDevice.create({ data });
  }

  const vlanIdsByNumber = new Map<number, string>();
  for (const vlan of network.vlans ?? []) {
    if (!Number.isInteger(vlan.vlanId) || vlan.vlanId < 1 || vlan.vlanId > 4094) continue;
    const saved = await tx.vLAN.upsert({
      where: { vlanId: vlan.vlanId },
      create: {
        vlanId: vlan.vlanId,
        name: vlan.name,
        description: vlan.description ?? null,
        environmentId: data.environmentId,
      },
      update: {
        name: vlan.name,
        description: vlan.description ?? null,
      },
    });
    vlanIdsByNumber.set(vlan.vlanId, saved.id);
  }

  for (const iface of network.interfaces ?? []) {
    if (!iface.name?.trim()) continue;
    await tx.networkInterface.upsert({
      where: { assetId_name: { assetId, name: iface.name.trim() } },
      create: {
        assetId,
        name: iface.name.trim(),
        type: iface.type ?? "ethernet",
        macAddress: iface.macAddress ?? null,
        ipAddress: iface.ipAddress ?? null,
        vlanId: iface.vlanId ? (vlanIdsByNumber.get(iface.vlanId) ?? null) : null,
        speedMbps: iface.speedMbps ?? null,
        status: iface.status ?? "unknown",
        isPhysical: iface.isPhysical ?? true,
        description: iface.description ?? null,
        discoveredAt: new Date(),
      },
      update: {
        type: iface.type ?? "ethernet",
        macAddress: iface.macAddress ?? null,
        ipAddress: iface.ipAddress ?? null,
        vlanId: iface.vlanId ? (vlanIdsByNumber.get(iface.vlanId) ?? null) : null,
        speedMbps: iface.speedMbps ?? null,
        status: iface.status ?? "unknown",
        isPhysical: iface.isPhysical ?? true,
        description: iface.description ?? null,
        discoveredAt: new Date(),
      },
    });
  }
}
