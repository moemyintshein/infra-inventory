import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { buildMeta, type ListMeta } from "@infravault/shared";
import { prisma } from "../../lib/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { buildOrderBy, contains, type OrderBy } from "../../lib/query";
import { createAssetForModule, hostnameFromName } from "../../lib/asset-link";
import { assertIp, parseSubnet } from "../../lib/ip";

const deviceInclude = {
  asset: {
    select: {
      id: true,
      hostname: true,
      status: true,
      interfaces: { include: { vlan: { select: { id: true, vlanId: true, name: true } } }, orderBy: { name: "asc" } },
    },
  },
  environment: { select: { id: true, name: true, color: true } },
  location: { select: { id: true, name: true } },
} satisfies Prisma.NetworkDeviceInclude;

const ASSET_TYPE_BY_ROLE: Record<string, string> = {
  switch: "network_switch",
  router: "router",
  firewall: "firewall",
  load_balancer: "load_balancer",
  other: "other",
};

export interface NetworkDeviceFilters {
  page: number;
  pageSize: number;
  sort?: string;
  q?: string;
  deviceRole?: string;
  vendor?: string;
  environmentId?: string;
  locationId?: string;
}

const SORTABLE = ["hostname", "vendor", "managementIp", "deviceRole", "createdAt", "updatedAt"];

export async function listNetworkDevices(filters: NetworkDeviceFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.NetworkDeviceWhereInput = {
    deletedAt: null,
    AND: [
      { OR: [{ assetId: null }, { asset: { deletedAt: null } }] },
      ...(filters.q
        ? [
            {
              OR: [
                { hostname: contains(filters.q) },
                { managementIp: contains(filters.q) },
                { vendor: contains(filters.q) },
                { model: contains(filters.q) },
                { serialNumber: contains(filters.q) },
              ],
            },
          ]
        : []),
    ],
    ...(filters.deviceRole ? { deviceRole: filters.deviceRole as never } : {}),
    ...(filters.vendor ? { vendor: contains(filters.vendor) } : {}),
    ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
    ...(filters.locationId ? { locationId: filters.locationId } : {}),
  };

  const orderBy: OrderBy = buildOrderBy(filters.sort, SORTABLE, { hostname: "asc" });
  const [total, items] = await prisma.$transaction([
    prisma.networkDevice.count({ where }),
    prisma.networkDevice.findMany({
      where,
      include: deviceInclude,
      orderBy,
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function getNetworkDevice(id: string) {
  const device = await prisma.networkDevice.findFirst({ where: { id, deletedAt: null }, include: deviceInclude });
  if (!device) throw new NotFoundError("Network device");
  return device;
}

export async function createNetworkDevice(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const role = (input.deviceRole as string) ?? "switch";
  const hostname = (input.hostname as string | undefined) ?? hostnameFromName((input.model as string) ?? "network-device", "net");

  // Asset and device are created atomically so a failed request cannot leave a
  // duplicate asset in the inventory.
  return prisma.$transaction(async (tx) => {
    const assetId =
      (input.assetId as string | null) ??
      (await createAssetForModule(
        {
          assetTypeSlug: ASSET_TYPE_BY_ROLE[role] ?? "other",
          hostname,
          displayName: hostname,
          manufacturer: (input.vendor as string) ?? null,
          model: (input.model as string) ?? null,
          serialNumber: (input.serialNumber as string) ?? null,
          managementIp: (input.managementIp as string) ?? null,
          environmentId: (input.environmentId as string) ?? null,
          locationId: (input.locationId as string) ?? null,
          description: (input.description as string) ?? null,
        },
        tx,
      ));

    const device = await tx.networkDevice.create({
      data: {
        assetId,
        hostname: (input.hostname as string) ?? null,
        managementIp: (input.managementIp as string) ?? null,
        vendor: (input.vendor as string) ?? null,
        model: (input.model as string) ?? null,
        serialNumber: (input.serialNumber as string) ?? null,
        firmware: (input.firmware as string) ?? null,
        deviceRole: role as never,
        portCount: (input.portCount as number) ?? null,
        osVersion: (input.osVersion as string) ?? null,
        environmentId: (input.environmentId as string | null) ?? null,
        locationId: (input.locationId as string | null) ?? null,
        description: (input.description as string) ?? null,
      },
      include: deviceInclude,
    });

    await recordAudit({
      action: "network.device_created",
      entityType: "networkDevice",
      entityId: device.id,
      changes: { hostname: device.hostname, role },
      actor,
      req,
      tx,
    });
    return device;
  });
}

export async function updateNetworkDevice(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.networkDevice.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Network device");

  const device = await prisma.networkDevice.update({
    where: { id },
    data: {
      ...(input.hostname !== undefined ? { hostname: (input.hostname as string) ?? null } : {}),
      ...(input.managementIp !== undefined ? { managementIp: (input.managementIp as string) ?? null } : {}),
      ...(input.vendor !== undefined ? { vendor: (input.vendor as string) ?? null } : {}),
      ...(input.model !== undefined ? { model: (input.model as string) ?? null } : {}),
      ...(input.serialNumber !== undefined ? { serialNumber: (input.serialNumber as string) ?? null } : {}),
      ...(input.firmware !== undefined ? { firmware: (input.firmware as string) ?? null } : {}),
      ...(input.deviceRole !== undefined ? { deviceRole: input.deviceRole as never } : {}),
      ...(input.portCount !== undefined ? { portCount: (input.portCount as number) ?? null } : {}),
      ...(input.osVersion !== undefined ? { osVersion: (input.osVersion as string) ?? null } : {}),
      ...(input.environmentId !== undefined ? { environmentId: input.environmentId as string | null } : {}),
      ...(input.locationId !== undefined ? { locationId: input.locationId as string | null } : {}),
      ...(input.description !== undefined ? { description: (input.description as string) ?? null } : {}),
    },
    include: deviceInclude,
  });
  await recordAudit({ action: "network.device_updated", entityType: "networkDevice", entityId: id, changes: input, actor, req });
  return device;
}

/**
 * Removes a network device and, by default, archives its linked asset so the
 * asset register does not keep a device that no longer exists.
 */
export async function deleteNetworkDevice(
  id: string,
  options: { deleteAsset: boolean },
  actor: AuditActor,
  req: Request,
) {
  const existing = await prisma.networkDevice.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Network device");

  await prisma.$transaction(async (tx) => {
    await tx.networkDevice.update({ where: { id }, data: { deletedAt: new Date() } });
    if (options.deleteAsset && existing.assetId) {
      await tx.asset.update({
        where: { id: existing.assetId },
        data: { deletedAt: new Date(), status: "archived", archivedAt: new Date() },
      });
    }
    await recordAudit({
      action: "network.device_deleted",
      entityType: "networkDevice",
      entityId: id,
      changes: { hostname: existing.hostname, assetId: existing.assetId, assetDeleted: options.deleteAsset },
      actor,
      req,
      tx,
    });
  });
}

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

export async function listInterfaces(filters: { assetId?: string; q?: string; status?: string }) {
  return prisma.networkInterface.findMany({
    where: {
      ...(filters.assetId ? { assetId: filters.assetId } : {}),
      ...(filters.status ? { status: filters.status as never } : {}),
      ...(filters.q
        ? {
            OR: [
              { name: contains(filters.q) },
              { macAddress: contains(filters.q) },
              { ipAddress: contains(filters.q) },
              { asset: { hostname: contains(filters.q) } },
            ],
          }
        : {}),
      asset: { deletedAt: null },
    },
    include: {
      asset: { select: { id: true, hostname: true, assetType: { select: { name: true, category: true } } } },
      vlan: { select: { id: true, vlanId: true, name: true } },
    },
    orderBy: [{ assetId: "asc" }, { name: "asc" }],
    take: 500,
  });
}

export async function createInterface(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const asset = await prisma.asset.findFirst({ where: { id: input.assetId as string, deletedAt: null } });
  if (!asset) throw new BadRequestError("The selected asset does not exist");

  if (input.ipAddress) assertIp(input.ipAddress as string);

  const duplicate = await prisma.networkInterface.findFirst({
    where: { assetId: asset.id, name: input.name as string },
  });
  if (duplicate) throw new ConflictError(`Interface "${input.name as string}" already exists on this asset`);

  const iface = await prisma.networkInterface.create({
    data: {
      assetId: asset.id,
      name: input.name as string,
      type: (input.type as never) ?? "ethernet",
      macAddress: (input.macAddress as string) ?? null,
      ipAddress: (input.ipAddress as string) ?? null,
      vlanId: (input.vlanId as string | null) ?? null,
      speedMbps: (input.speedMbps as number) ?? null,
      status: (input.status as never) ?? "unknown",
      isPhysical: (input.isPhysical as boolean) ?? true,
      description: (input.description as string) ?? null,
    },
    include: { vlan: { select: { id: true, vlanId: true, name: true } } },
  });
  await recordAudit({ action: "network.interface_created", entityType: "networkInterface", entityId: iface.id, changes: { assetId: asset.id, name: iface.name }, actor, req });
  return iface;
}

export async function updateInterface(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.networkInterface.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Network interface");
  if (input.ipAddress) assertIp(input.ipAddress as string);

  const iface = await prisma.networkInterface.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.type !== undefined ? { type: input.type as never } : {}),
      ...(input.macAddress !== undefined ? { macAddress: (input.macAddress as string) ?? null } : {}),
      ...(input.ipAddress !== undefined ? { ipAddress: (input.ipAddress as string) ?? null } : {}),
      ...(input.vlanId !== undefined ? { vlanId: input.vlanId as string | null } : {}),
      ...(input.speedMbps !== undefined ? { speedMbps: (input.speedMbps as number) ?? null } : {}),
      ...(input.status !== undefined ? { status: input.status as never } : {}),
      ...(input.isPhysical !== undefined ? { isPhysical: input.isPhysical as boolean } : {}),
      ...(input.description !== undefined ? { description: (input.description as string) ?? null } : {}),
    },
    include: { vlan: { select: { id: true, vlanId: true, name: true } } },
  });
  await recordAudit({ action: "network.interface_updated", entityType: "networkInterface", entityId: id, changes: input, actor, req });
  return iface;
}

export async function deleteInterface(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.networkInterface.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Network interface");
  await prisma.networkInterface.delete({ where: { id } });
  await recordAudit({ action: "network.interface_deleted", entityType: "networkInterface", entityId: id, changes: { name: existing.name }, actor, req });
}

// ---------------------------------------------------------------------------
// VLANs
// ---------------------------------------------------------------------------

export async function listVlans(filters: { q?: string; environmentId?: string }) {
  return prisma.vLAN.findMany({
    where: {
      ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
      ...(filters.q ? { OR: [{ name: contains(filters.q) }, { description: contains(filters.q) }] } : {}),
    },
    include: {
      environment: { select: { id: true, name: true } },
      _count: { select: { ipAddresses: true, subnets: true, interfaces: true } },
    },
    orderBy: { vlanId: "asc" },
  });
}

export async function createVlan(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.vLAN.findUnique({ where: { vlanId: input.vlanId as number } });
  if (existing) throw new ConflictError(`VLAN ${input.vlanId as number} already exists`);
  const vlan = await prisma.vLAN.create({
    data: {
      vlanId: input.vlanId as number,
      name: input.name as string,
      description: (input.description as string) ?? null,
      environmentId: (input.environmentId as string | null) ?? null,
    },
  });
  await recordAudit({ action: "network.vlan_created", entityType: "vlan", entityId: vlan.id, changes: { vlanId: vlan.vlanId, name: vlan.name }, actor, req });
  return vlan;
}

export async function updateVlan(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.vLAN.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("VLAN");
  if (input.vlanId && input.vlanId !== existing.vlanId) {
    const duplicate = await prisma.vLAN.findUnique({ where: { vlanId: input.vlanId as number } });
    if (duplicate) throw new ConflictError(`VLAN ${input.vlanId as number} already exists`);
  }
  const vlan = await prisma.vLAN.update({
    where: { id },
    data: {
      ...(input.vlanId !== undefined ? { vlanId: input.vlanId as number } : {}),
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.description !== undefined ? { description: (input.description as string) ?? null } : {}),
      ...(input.environmentId !== undefined ? { environmentId: input.environmentId as string | null } : {}),
    },
  });
  await recordAudit({ action: "network.vlan_updated", entityType: "vlan", entityId: id, changes: input, actor, req });
  return vlan;
}

export async function deleteVlan(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.vLAN.findUnique({ where: { id }, include: { _count: { select: { ipAddresses: true, subnets: true } } } });
  if (!existing) throw new NotFoundError("VLAN");
  if (existing._count.ipAddresses > 0 || existing._count.subnets > 0) {
    throw new ConflictError("This VLAN still has subnets or IP addresses assigned");
  }
  await prisma.vLAN.delete({ where: { id } });
  await recordAudit({ action: "network.vlan_deleted", entityType: "vlan", entityId: id, changes: { vlanId: existing.vlanId }, actor, req });
}

// ---------------------------------------------------------------------------
// Subnets
// ---------------------------------------------------------------------------

export async function listSubnets(filters: { q?: string; environmentId?: string; vlanId?: string }) {
  return prisma.subnet.findMany({
    where: {
      ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
      ...(filters.vlanId ? { vlanId: filters.vlanId } : {}),
      ...(filters.q ? { OR: [{ name: contains(filters.q) }, { cidr: contains(filters.q) }] } : {}),
    },
    include: {
      vlan: { select: { id: true, vlanId: true, name: true } },
      environment: { select: { id: true, name: true } },
      _count: { select: { ipAddresses: true } },
    },
    orderBy: { cidr: "asc" },
  });
}

export async function createSubnet(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const parsed = parseSubnet(input.cidr as string);
  const duplicate = await prisma.subnet.findUnique({ where: { cidr: parsed.cidr } });
  if (duplicate) throw new ConflictError("This subnet already exists");

  if (input.gateway) {
    assertIp(input.gateway as string);
    if (!parsed.contains(input.gateway as string)) throw new BadRequestError("The gateway must belong to the subnet");
  }

  const subnet = await prisma.subnet.create({
    data: {
      cidr: parsed.cidr,
      name: input.name as string,
      gateway: (input.gateway as string) ?? null,
      vlanId: (input.vlanId as string | null) ?? null,
      environmentId: (input.environmentId as string | null) ?? null,
      description: (input.description as string) ?? null,
      networkAddress: parsed.networkAddress,
      broadcast: parsed.broadcast,
      prefixLength: parsed.prefixLength,
    },
    include: { vlan: true, environment: true },
  });
  await recordAudit({ action: "network.subnet_created", entityType: "subnet", entityId: subnet.id, changes: { cidr: subnet.cidr }, actor, req });
  return subnet;
}

export async function updateSubnet(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.subnet.findUnique({ where: { id }, include: { _count: { select: { ipAddresses: true } } } });
  if (!existing) throw new NotFoundError("Subnet");

  let parsed: ReturnType<typeof parseSubnet> | null = null;
  if (input.cidr && input.cidr !== existing.cidr) {
    if (existing._count.ipAddresses > 0) {
      throw new ConflictError("The CIDR cannot be changed while IP addresses are assigned to this subnet");
    }
    parsed = parseSubnet(input.cidr as string);
    const duplicate = await prisma.subnet.findUnique({ where: { cidr: parsed.cidr } });
    if (duplicate) throw new ConflictError("This subnet already exists");
  }

  const subnet = await prisma.subnet.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.gateway !== undefined ? { gateway: (input.gateway as string) ?? null } : {}),
      ...(input.vlanId !== undefined ? { vlanId: input.vlanId as string | null } : {}),
      ...(input.environmentId !== undefined ? { environmentId: input.environmentId as string | null } : {}),
      ...(input.description !== undefined ? { description: (input.description as string) ?? null } : {}),
      ...(parsed
        ? { cidr: parsed.cidr, networkAddress: parsed.networkAddress, broadcast: parsed.broadcast, prefixLength: parsed.prefixLength }
        : {}),
    },
    include: { vlan: true, environment: true },
  });
  await recordAudit({ action: "network.subnet_updated", entityType: "subnet", entityId: id, changes: input, actor, req });
  return subnet;
}

export async function deleteSubnet(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.subnet.findUnique({ where: { id }, include: { _count: { select: { ipAddresses: true } } } });
  if (!existing) throw new NotFoundError("Subnet");
  if (existing._count.ipAddresses > 0) throw new ConflictError("Remove the IP addresses assigned to this subnet first");
  await prisma.subnet.delete({ where: { id } });
  await recordAudit({ action: "network.subnet_deleted", entityType: "subnet", entityId: id, changes: { cidr: existing.cidr }, actor, req });
}

// ---------------------------------------------------------------------------
// IP addresses
// ---------------------------------------------------------------------------

export interface IpFilters {
  page: number;
  pageSize: number;
  q?: string;
  subnetId?: string;
  vlanId?: string;
  environmentId?: string;
  assetId?: string;
  assignmentStatus?: string;
}

export async function listIpAddresses(filters: IpFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.IPAddressWhereInput = {
    ...(filters.subnetId ? { subnetId: filters.subnetId } : {}),
    ...(filters.vlanId ? { vlanId: filters.vlanId } : {}),
    ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
    ...(filters.assetId ? { assetId: filters.assetId } : {}),
    ...(filters.assignmentStatus ? { assignmentStatus: filters.assignmentStatus as never } : {}),
    ...(filters.q
      ? {
          OR: [
            { address: contains(filters.q) },
            { hostname: contains(filters.q) },
            { dnsName: contains(filters.q) },
            { asset: { hostname: contains(filters.q) } },
          ],
        }
      : {}),
  };

  const [total, items] = await prisma.$transaction([
    prisma.iPAddress.count({ where }),
    prisma.iPAddress.findMany({
      where,
      include: {
        subnet: { select: { id: true, cidr: true, name: true } },
        vlan: { select: { id: true, vlanId: true, name: true } },
        environment: { select: { id: true, name: true } },
        asset: { select: { id: true, hostname: true, displayName: true } },
      },
      orderBy: { address: "asc" },
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

async function assertIpAvailable(address: string, subnetId: string | null, excludeId?: string): Promise<void> {
  // Duplicate checks are scoped to the subnet, matching how IPAM works: the
  // same address may exist in different VRFs/subnets, never twice in one.
  const duplicate = await prisma.iPAddress.findFirst({
    where: {
      address,
      subnetId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    include: { asset: { select: { hostname: true } } },
  });
  if (duplicate) {
    throw new ConflictError(
      `IP address ${address} is already recorded${duplicate.asset ? ` against ${duplicate.asset.hostname}` : ""}`,
      { existingIpId: duplicate.id },
    );
  }
}

export async function createIpAddress(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const address = input.address as string;
  assertIp(address);

  let subnet = null;
  if (input.subnetId) {
    subnet = await prisma.subnet.findUnique({ where: { id: input.subnetId as string } });
    if (!subnet) throw new BadRequestError("The selected subnet does not exist");
    const parsed = parseSubnet(subnet.cidr);
    if (!parsed.contains(address)) {
      throw new BadRequestError(`IP address ${address} is not inside subnet ${subnet.cidr}`);
    }
  }

  await assertIpAvailable(address, subnet?.id ?? null);

  const requestedStatus = (input.assignmentStatus as string | undefined) ?? (input.assetId ? "assigned" : "available");
  const assignmentStatus = input.assetId && requestedStatus === "available" ? "assigned" : requestedStatus;

  const ip = await prisma.iPAddress.create({
    data: {
      address,
      subnetId: subnet?.id ?? null,
      gateway: (input.gateway as string) ?? subnet?.gateway ?? null,
      vlanId: (input.vlanId as string | null) ?? subnet?.vlanId ?? null,
      environmentId: (input.environmentId as string | null) ?? subnet?.environmentId ?? null,
      assetId: (input.assetId as string | null) ?? null,
      interfaceId: (input.interfaceId as string | null) ?? null,
      assignmentStatus: assignmentStatus as never,
      hostname: (input.hostname as string) ?? null,
      dnsName: (input.dnsName as string) ?? null,
      notes: (input.notes as string) ?? null,
    },
    include: { subnet: true, asset: { select: { id: true, hostname: true } } },
  });
  await recordAudit({ action: "network.ip_created", entityType: "ipAddress", entityId: ip.id, changes: { address, subnetId: ip.subnetId }, actor, req });
  return ip;
}

export async function updateIpAddress(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.iPAddress.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("IP address");

  const address = (input.address as string | undefined) ?? existing.address;
  assertIp(address);

  const subnetId = input.subnetId !== undefined ? (input.subnetId as string | null) : existing.subnetId;
  if (subnetId) {
    const subnet = await prisma.subnet.findUnique({ where: { id: subnetId } });
    if (!subnet) throw new BadRequestError("The selected subnet does not exist");
    if (!parseSubnet(subnet.cidr).contains(address)) {
      throw new BadRequestError(`IP address ${address} is not inside subnet ${subnet.cidr}`);
    }
  }

  if (address !== existing.address || subnetId !== existing.subnetId) {
    await assertIpAvailable(address, subnetId, id);
  }

  const ip = await prisma.iPAddress.update({
    where: { id },
    data: {
      ...(input.address !== undefined ? { address } : {}),
      ...(input.subnetId !== undefined ? { subnetId } : {}),
      ...(input.gateway !== undefined ? { gateway: (input.gateway as string) ?? null } : {}),
      ...(input.vlanId !== undefined ? { vlanId: input.vlanId as string | null } : {}),
      ...(input.environmentId !== undefined ? { environmentId: input.environmentId as string | null } : {}),
      ...(input.assetId !== undefined ? { assetId: input.assetId as string | null } : {}),
      ...(input.interfaceId !== undefined ? { interfaceId: input.interfaceId as string | null } : {}),
      ...(input.assignmentStatus !== undefined ? { assignmentStatus: input.assignmentStatus as never } : {}),
      ...(input.hostname !== undefined ? { hostname: (input.hostname as string) ?? null } : {}),
      ...(input.dnsName !== undefined ? { dnsName: (input.dnsName as string) ?? null } : {}),
      ...(input.notes !== undefined ? { notes: (input.notes as string) ?? null } : {}),
    },
    include: { subnet: true, asset: { select: { id: true, hostname: true } } },
  });
  await recordAudit({ action: "network.ip_updated", entityType: "ipAddress", entityId: id, changes: input, actor, req });
  return ip;
}

export async function assignIp(
  id: string,
  input: { assetId: string; interfaceId?: string | null; hostname?: string; assignmentStatus: string },
  actor: AuditActor,
  req: Request,
) {
  const existing = await prisma.iPAddress.findUnique({ where: { id }, include: { asset: true } });
  if (!existing) throw new NotFoundError("IP address");
  if (existing.assignmentStatus === "assigned" && existing.assetId && existing.assetId !== input.assetId) {
    throw new ConflictError(`This IP address is already assigned to ${existing.asset?.hostname ?? "another asset"}`);
  }
  const asset = await prisma.asset.findFirst({ where: { id: input.assetId, deletedAt: null } });
  if (!asset) throw new BadRequestError("The selected asset does not exist");

  const ip = await prisma.iPAddress.update({
    where: { id },
    data: {
      assetId: asset.id,
      interfaceId: input.interfaceId ?? null,
      hostname: input.hostname ?? asset.hostname,
      assignmentStatus: input.assignmentStatus as never,
    },
    include: { asset: { select: { id: true, hostname: true } }, subnet: true },
  });
  await recordAudit({ action: "network.ip_assigned", entityType: "ipAddress", entityId: id, changes: { assetId: asset.id }, actor, req });
  return ip;
}

export async function releaseIp(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.iPAddress.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("IP address");
  const ip = await prisma.iPAddress.update({
    where: { id },
    data: { assetId: null, interfaceId: null, hostname: null, assignmentStatus: "available" },
  });
  await recordAudit({ action: "network.ip_released", entityType: "ipAddress", entityId: id, changes: { previousAssetId: existing.assetId }, actor, req });
  return ip;
}

export async function deleteIpAddress(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.iPAddress.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("IP address");
  await prisma.iPAddress.delete({ where: { id } });
  await recordAudit({ action: "network.ip_deleted", entityType: "ipAddress", entityId: id, changes: { address: existing.address }, actor, req });
}
