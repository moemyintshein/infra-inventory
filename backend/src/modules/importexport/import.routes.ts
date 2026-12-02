import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import { idParamSchema } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData } from "../../lib/http";
import { importUpload } from "../../lib/uploads";
import { BadRequestError } from "../../lib/errors";
import { EXPORT_ROW_LIMIT, sendExport } from "../../lib/export";
import { listAssets } from "../assets/assets.service";
import { listApplications } from "../applications/applications.service";
import { listStorageSystems } from "../storage/storage.service";
import { listIpAddresses, listNetworkDevices, listSubnets, listVlans } from "../network/network.service";
import { listAssetServices, listPorts, listServices, listWebServices } from "../services/services.service";
import {
  listClusters,
  listDatacenters,
  listDatastores,
  listHosts,
  listManagers,
  listVirtualMachines,
} from "../vmware/vmware.service";
import {
  listClusters as listKubernetesClusters,
  listIngresses as listKubernetesIngresses,
  listNamespaces as listKubernetesNamespaces,
  listNodes as listKubernetesNodes,
  listPersistentVolumeClaims as listKubernetesPersistentVolumeClaims,
  listPersistentVolumes as listKubernetesPersistentVolumes,
  listPods as listKubernetesPods,
  listServices as listKubernetesServices,
  listWorkloads as listKubernetesWorkloads,
} from "../kubernetes/kubernetes.service";
import {
  commitImport,
  createPreview,
  getImportJob,
  listImportJobs,
  templateCsv,
  TEMPLATES,
  type ImportEntity,
} from "./import.service";

export const importExportRouter = Router();

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

const ENTITIES = ["server", "storage", "network", "application", "ip"] as const;

importExportRouter.post(
  "/import/preview",
  requirePermission("import:run"),
  importUpload().single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new BadRequestError("Upload a CSV or XLSX file");
    const rawType = Array.isArray(req.body?.type) ? req.body.type[0] : req.body?.type;
    const parsed = z.enum(ENTITIES).safeParse(rawType);
    if (!parsed.success) throw new BadRequestError("Select a valid import type");

    const result = await createPreview({
      entity: parsed.data as ImportEntity,
      file: req.file,
      actor: actor(req),
      req,
    });
    sendCreated(res, result);
  }),
);

importExportRouter.post(
  "/import/:id/commit",
  requirePermission("import:run"),
  validate(idParamSchema, "params"),
  validate(z.object({ mode: z.enum(["upsert", "skip"]).default("upsert") })),
  asyncHandler(async (req, res) => {
    const mode = (req.validatedBody as { mode: "upsert" | "skip" }).mode;
    sendData(
      res,
      await commitImport((req.validatedParams as { id: string }).id, { mode, actor: actor(req), req }),
    );
  }),
);

importExportRouter.get(
  "/import/jobs",
  requirePermission("import:run"),
  validate(z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(25) }), "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as { page: number; pageSize: number };
    const result = await listImportJobs(q.page, q.pageSize);
    res.status(200).json({
      data: result.items,
      meta: {
        page: q.page,
        pageSize: q.pageSize,
        total: result.total,
        totalPages: Math.max(1, Math.ceil(result.total / q.pageSize)),
      },
    });
  }),
);

importExportRouter.get(
  "/import/jobs/:id",
  requirePermission("import:run"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await getImportJob((req.validatedParams as { id: string }).id));
  }),
);

importExportRouter.get(
  "/import/templates/:type",
  requirePermission("import:run"),
  validate(z.object({ type: z.enum(ENTITIES) }), "params"),
  asyncHandler(async (req, res) => {
    const type = (req.validatedParams as { type: ImportEntity }).type;
    res.setHeader("content-type", "text/csv; charset=utf-8");
    res.setHeader("content-disposition", `attachment; filename="infravault-${type}-template.csv"`);
    res.send(templateCsv(type));
  }),
);

// Export --------------------------------------------------------------------

const exportCommon = {
  format: z.enum(["csv", "xlsx"]).default("csv"),
  q: z.string().trim().max(200).optional(),
};

function bytesToGb(value: bigint | number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.round((numeric / 1024 ** 3) * 100) / 100 : null;
}

const exportQuerySchema = z.object({
  ...exportCommon,
  assetTypeId: z.string().uuid().optional(),
  category: z.string().optional(),
  archived: z.enum(["true", "false", "all"]).optional(),
  environmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  status: z.string().optional(),
  source: z.string().optional(),
  owner: z.string().optional(),
});

importExportRouter.get(
  "/export/assets",
  requirePermission("export:run"),
  validate(exportQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof exportQuerySchema>;
    const result = await listAssets({
      page: 1,
      pageSize: EXPORT_ROW_LIMIT,
      q: q.q,
      assetTypeId: q.assetTypeId,
      category: q.category,
      environmentId: q.environmentId,
      locationId: q.locationId,
      status: q.status,
      source: q.source,
      owner: q.owner,
      archived: q.archived === "all" ? undefined : q.archived === "true",
    });

    await sendExport(
      res,
      "assets",
      [
        { key: "hostname", label: "Hostname", width: 36 },
        { key: "assetTag", label: "Asset Tag", width: 16 },
        { key: "displayName", label: "Display Name", width: 28 },
        { key: "assetType", label: "Asset Type", width: 20 },
        { key: "environment", label: "Environment", width: 16 },
        { key: "status", label: "Status", width: 12 },
        { key: "primaryIp", label: "Primary IP", width: 16 },
        { key: "managementIp", label: "Management IP", width: 16 },
        { key: "manufacturer", label: "Manufacturer", width: 16 },
        { key: "model", label: "Model", width: 22 },
        { key: "serialNumber", label: "Serial Number", width: 20 },
        { key: "operatingSystem", label: "Operating System", width: 28 },
        { key: "cpuCores", label: "CPU Cores", width: 10 },
        { key: "memoryGb", label: "Memory (GB)", width: 12 },
        { key: "ownerName", label: "Owner", width: 22 },
        { key: "ownerEmail", label: "Owner Email", width: 28 },
        { key: "location", label: "Location", width: 20 },
        { key: "source", label: "Source", width: 12 },
        { key: "lastDiscoveredAt", label: "Last Discovered", width: 22 },
      ],
      result.items.map((asset) => ({
        hostname: asset.hostname,
        assetTag: asset.assetTag,
        displayName: asset.displayName,
        assetType: asset.assetType.name,
        environment: asset.environment?.name ?? "",
        status: asset.status,
        primaryIp: asset.primaryIp,
        managementIp: asset.managementIp,
        manufacturer: asset.manufacturer,
        model: asset.model,
        serialNumber: asset.serialNumber,
        operatingSystem: asset.operatingSystem ? `${asset.operatingSystem.name} ${asset.operatingSystem.version}` : "",
        cpuCores: asset.cpuCores,
        memoryGb: asset.memoryMb !== null ? Math.round((asset.memoryMb / 1024) * 100) / 100 : null,
        ownerName: asset.ownerName,
        ownerEmail: asset.ownerEmail,
        location: asset.location?.name ?? "",
        source: asset.source,
        lastDiscoveredAt: asset.lastDiscoveredAt?.toISOString() ?? "",
      })),
      q.format,
    );
  }),
);

const applicationExportSchema = z.object({
  ...exportCommon,
  environmentId: z.string().uuid().optional(),
  status: z.string().optional(),
  criticality: z.string().optional(),
  category: z.string().optional(),
  owner: z.string().optional(),
});

importExportRouter.get(
  "/export/applications",
  requirePermission("export:run"),
  validate(applicationExportSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof applicationExportSchema>;
    const result = await listApplications({
      page: 1,
      pageSize: EXPORT_ROW_LIMIT,
      q: q.q,
      environmentId: q.environmentId,
      status: q.status,
      criticality: q.criticality,
      category: q.category,
      owner: q.owner,
    });

    await sendExport(
      res,
      "applications",
      [
        { key: "name", label: "Application", width: 28 },
        { key: "code", label: "Code", width: 14 },
        { key: "category", label: "Category", width: 18 },
        { key: "criticality", label: "Criticality", width: 12 },
        { key: "status", label: "Status", width: 14 },
        { key: "environment", label: "Environment", width: 16 },
        { key: "businessOwner", label: "Business Owner", width: 24 },
        { key: "technicalOwner", label: "Technical Owner", width: 24 },
        { key: "ownerEmail", label: "Owner Email", width: 28 },
        { key: "productionUrl", label: "Production URL", width: 32 },
        { key: "servers", label: "Servers", width: 10 },
        { key: "description", label: "Description", width: 40 },
      ],
      result.items.map((app) => ({
        name: app.name,
        code: app.code,
        category: app.category,
        criticality: app.criticality,
        status: app.status,
        environment: app.environment?.name ?? "",
        businessOwner: app.businessOwner,
        technicalOwner: app.technicalOwner,
        ownerEmail: app.ownerEmail,
        productionUrl: app.productionUrl,
        servers: app.servers.length,
        description: app.description,
      })),
      q.format,
    );
  }),
);

const storageExportSchema = z.object({
  ...exportCommon,
  vendor: z.string().optional(),
  adapter: z.string().optional(),
  healthStatus: z.string().optional(),
  environmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
});

importExportRouter.get(
  "/export/storage-systems",
  requirePermission("export:run"),
  validate(storageExportSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof storageExportSchema>;
    const result = await listStorageSystems({
      page: 1,
      pageSize: EXPORT_ROW_LIMIT,
      q: q.q,
      vendor: q.vendor,
      adapter: q.adapter,
      healthStatus: q.healthStatus,
      environmentId: q.environmentId,
      locationId: q.locationId,
    });

    await sendExport(
      res,
      "storage-systems",
      [
        { key: "name", label: "Storage System", width: 30 },
        { key: "vendor", label: "Vendor", width: 14 },
        { key: "model", label: "Model", width: 24 },
        { key: "serialNumber", label: "Serial Number", width: 20 },
        { key: "managementIp", label: "Management IP", width: 16 },
        { key: "firmwareVersion", label: "Firmware", width: 16 },
        { key: "adapter", label: "Adapter", width: 16 },
        { key: "healthStatus", label: "Health", width: 12 },
        { key: "totalGb", label: "Total (GB)", width: 14 },
        { key: "usedGb", label: "Used (GB)", width: 14 },
        { key: "freeGb", label: "Free (GB)", width: 14 },
        { key: "usagePercent", label: "Usage %", width: 12 },
        { key: "environment", label: "Environment", width: 16 },
        { key: "location", label: "Location", width: 20 },
        { key: "pools", label: "Pools", width: 10 },
        { key: "volumes", label: "Volumes", width: 10 },
        { key: "description", label: "Description", width: 40 },
      ],
      (result.items as any[]).map((system) => ({
        name: system.name,
        vendor: system.vendor,
        model: system.model,
        serialNumber: system.serialNumber,
        managementIp: system.managementIp,
        firmwareVersion: system.firmwareVersion,
        adapter: system.adapter,
        healthStatus: system.healthStatus,
        totalGb: bytesToGb(system.totalBytes),
        usedGb: bytesToGb(system.usedBytes),
        freeGb: bytesToGb(system.freeBytes),
        usagePercent: system.usagePercent,
        environment: system.environment?.name ?? "",
        location: system.location?.name ?? "",
        pools: system._count?.pools ?? 0,
        volumes: system._count?.volumes ?? 0,
        description: system.description,
      })),
      q.format,
    );
  }),
);

const networkDeviceExportSchema = z.object({
  ...exportCommon,
  deviceRole: z.string().optional(),
  vendor: z.string().optional(),
  environmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
});

importExportRouter.get(
  "/export/network-devices",
  requirePermission("export:run"),
  validate(networkDeviceExportSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof networkDeviceExportSchema>;
    const result = await listNetworkDevices({
      page: 1,
      pageSize: EXPORT_ROW_LIMIT,
      q: q.q,
      deviceRole: q.deviceRole,
      vendor: q.vendor,
      environmentId: q.environmentId,
      locationId: q.locationId,
    });

    await sendExport(
      res,
      "network-devices",
      [
        { key: "hostname", label: "Hostname", width: 36 },
        { key: "deviceRole", label: "Role", width: 16 },
        { key: "vendor", label: "Vendor", width: 14 },
        { key: "model", label: "Model", width: 24 },
        { key: "serialNumber", label: "Serial Number", width: 20 },
        { key: "firmware", label: "Firmware", width: 16 },
        { key: "managementIp", label: "Management IP", width: 16 },
        { key: "portCount", label: "Port Count", width: 12 },
        { key: "environment", label: "Environment", width: 16 },
        { key: "location", label: "Location", width: 20 },
        { key: "asset", label: "Linked Asset", width: 36 },
        { key: "description", label: "Description", width: 40 },
      ],
      (result.items as any[]).map((device) => ({
        hostname: device.hostname,
        deviceRole: device.deviceRole,
        vendor: device.vendor,
        model: device.model,
        serialNumber: device.serialNumber,
        firmware: device.firmware,
        managementIp: device.managementIp,
        portCount: device.portCount,
        environment: device.environment?.name ?? "",
        location: device.location?.name ?? "",
        asset: device.asset?.hostname ?? "",
        description: device.description,
      })),
      q.format,
    );
  }),
);

const vlanExportSchema = z.object({
  ...exportCommon,
  environmentId: z.string().uuid().optional(),
});

importExportRouter.get(
  "/export/vlans",
  requirePermission("export:run"),
  validate(vlanExportSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof vlanExportSchema>;
    const vlans = await listVlans({ q: q.q, environmentId: q.environmentId });

    await sendExport(
      res,
      "vlans",
      [
        { key: "vlanId", label: "VLAN", width: 10 },
        { key: "name", label: "Name", width: 28 },
        { key: "environment", label: "Environment", width: 16 },
        { key: "subnets", label: "Subnets", width: 10 },
        { key: "ipAddresses", label: "IP Addresses", width: 14 },
        { key: "interfaces", label: "Interfaces", width: 12 },
        { key: "description", label: "Description", width: 40 },
      ],
      (vlans as any[]).map((vlan) => ({
        vlanId: vlan.vlanId,
        name: vlan.name,
        environment: vlan.environment?.name ?? "",
        subnets: vlan._count?.subnets ?? 0,
        ipAddresses: vlan._count?.ipAddresses ?? 0,
        interfaces: vlan._count?.interfaces ?? 0,
        description: vlan.description,
      })),
      q.format,
    );
  }),
);

const subnetExportSchema = z.object({
  ...exportCommon,
  environmentId: z.string().uuid().optional(),
  vlanId: z.string().uuid().optional(),
});

importExportRouter.get(
  "/export/subnets",
  requirePermission("export:run"),
  validate(subnetExportSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof subnetExportSchema>;
    const subnets = await listSubnets({ q: q.q, environmentId: q.environmentId, vlanId: q.vlanId });

    await sendExport(
      res,
      "subnets",
      [
        { key: "cidr", label: "CIDR", width: 20 },
        { key: "name", label: "Name", width: 28 },
        { key: "gateway", label: "Gateway", width: 16 },
        { key: "vlan", label: "VLAN", width: 16 },
        { key: "environment", label: "Environment", width: 16 },
        { key: "ipAddresses", label: "IP Addresses", width: 14 },
        { key: "description", label: "Description", width: 40 },
      ],
      (subnets as any[]).map((subnet) => ({
        cidr: subnet.cidr,
        name: subnet.name,
        gateway: subnet.gateway,
        vlan: subnet.vlan ? `${subnet.vlan.vlanId} · ${subnet.vlan.name}` : "",
        environment: subnet.environment?.name ?? "",
        ipAddresses: subnet._count?.ipAddresses ?? 0,
        description: subnet.description,
      })),
      q.format,
    );
  }),
);

const ipExportSchema = z.object({
  ...exportCommon,
  subnetId: z.string().uuid().optional(),
  vlanId: z.string().uuid().optional(),
  environmentId: z.string().uuid().optional(),
  assetId: z.string().uuid().optional(),
  assignmentStatus: z.string().optional(),
});

importExportRouter.get(
  "/export/ip-addresses",
  requirePermission("export:run"),
  validate(ipExportSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof ipExportSchema>;
    const result = await listIpAddresses({
      page: 1,
      pageSize: EXPORT_ROW_LIMIT,
      q: q.q,
      subnetId: q.subnetId,
      vlanId: q.vlanId,
      environmentId: q.environmentId,
      assetId: q.assetId,
      assignmentStatus: q.assignmentStatus,
    });

    await sendExport(
      res,
      "ip-addresses",
      [
        { key: "address", label: "IP Address", width: 18 },
        { key: "subnet", label: "Subnet", width: 18 },
        { key: "vlan", label: "VLAN", width: 16 },
        { key: "assignmentStatus", label: "Status", width: 12 },
        { key: "hostname", label: "Hostname", width: 36 },
        { key: "dnsName", label: "DNS Name", width: 32 },
        { key: "asset", label: "Assigned Asset", width: 36 },
        { key: "environment", label: "Environment", width: 16 },
        { key: "notes", label: "Notes", width: 40 },
      ],
      (result.items as any[]).map((ip) => ({
        address: ip.address,
        subnet: ip.subnet?.cidr ?? "",
        vlan: ip.vlan ? `${ip.vlan.vlanId} · ${ip.vlan.name}` : "",
        assignmentStatus: ip.assignmentStatus,
        hostname: ip.hostname,
        dnsName: ip.dnsName,
        asset: ip.asset?.hostname ?? "",
        environment: ip.environment?.name ?? "",
        notes: ip.notes,
      })),
      q.format,
    );
  }),
);

const serviceExportSchema = z.object({
  ...exportCommon,
  serviceType: z.string().optional(),
});

importExportRouter.get(
  "/export/services",
  requirePermission("export:run"),
  validate(serviceExportSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof serviceExportSchema>;
    const services = await listServices({ q: q.q, serviceType: q.serviceType });

    await sendExport(
      res,
      "services",
      [
        { key: "name", label: "Service", width: 28 },
        { key: "displayName", label: "Display Name", width: 28 },
        { key: "serviceType", label: "Type", width: 16 },
        { key: "vendor", label: "Vendor", width: 16 },
        { key: "version", label: "Version", width: 14 },
        { key: "installedOn", label: "Installed On", width: 12 },
        { key: "description", label: "Description", width: 40 },
      ],
      (services as any[]).map((service) => ({
        name: service.name,
        displayName: service.displayName,
        serviceType: service.serviceType,
        vendor: service.vendor,
        version: service.version,
        installedOn: service._count?.assetServices ?? 0,
        description: service.description,
      })),
      q.format,
    );
  }),
);

const assignmentExportSchema = z.object({
  ...exportCommon,
  assetId: z.string().uuid().optional(),
  serviceId: z.string().uuid().optional(),
  runningStatus: z.string().optional(),
  source: z.string().optional(),
});

importExportRouter.get(
  "/export/service-assignments",
  requirePermission("export:run"),
  validate(assignmentExportSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof assignmentExportSchema>;
    const result = await listAssetServices({
      page: 1,
      pageSize: EXPORT_ROW_LIMIT,
      q: q.q,
      assetId: q.assetId,
      serviceId: q.serviceId,
      runningStatus: q.runningStatus,
      source: q.source,
    });

    await sendExport(
      res,
      "service-assignments",
      [
        { key: "asset", label: "Asset", width: 36 },
        { key: "service", label: "Service", width: 28 },
        { key: "processName", label: "Process", width: 24 },
        { key: "startupType", label: "Startup", width: 16 },
        { key: "runningStatus", label: "Status", width: 14 },
        { key: "version", label: "Version", width: 14 },
        { key: "source", label: "Source", width: 14 },
      ],
      (result.items as any[]).map((row) => ({
        asset: row.asset?.hostname ?? "",
        service: row.service?.displayName ?? row.service?.name ?? "",
        processName: row.processName,
        startupType: row.startupType,
        runningStatus: row.runningStatus,
        version: row.version,
        source: row.source,
      })),
      q.format,
    );
  }),
);

const portExportSchema = z.object({
  ...exportCommon,
  portNumber: z.coerce.number().int().min(1).max(65535).optional(),
  protocol: z.string().optional(),
  listeningStatus: z.string().optional(),
  assetId: z.string().uuid().optional(),
  source: z.string().optional(),
});

importExportRouter.get(
  "/export/ports",
  requirePermission("export:run"),
  validate(portExportSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof portExportSchema>;
    const result = await listPorts({
      page: 1,
      pageSize: EXPORT_ROW_LIMIT,
      q: q.q,
      portNumber: q.portNumber,
      protocol: q.protocol,
      listeningStatus: q.listeningStatus,
      assetId: q.assetId,
      source: q.source,
    });

    await sendExport(
      res,
      "ports",
      [
        { key: "hostname", label: "Hostname", width: 36 },
        { key: "portNumber", label: "Port", width: 8 },
        { key: "protocol", label: "Protocol", width: 10 },
        { key: "serviceName", label: "Service", width: 22 },
        { key: "processName", label: "Process", width: 22 },
        { key: "bindAddress", label: "Bind Address", width: 16 },
        { key: "listeningStatus", label: "State", width: 14 },
        { key: "source", label: "Source", width: 12 },
        { key: "firewallRule", label: "Firewall Rule", width: 14 },
        { key: "description", label: "Description", width: 40 },
      ],
      (result.items as any[]).map((port) => ({
        hostname: port.asset?.hostname ?? "",
        portNumber: port.portNumber,
        protocol: port.protocol,
        serviceName: port.serviceName,
        processName: port.processName,
        bindAddress: port.bindAddress,
        listeningStatus: port.listeningStatus,
        source: port.source,
        firewallRule: port.isFirewallRule ? "Yes" : "No",
        description: port.description,
      })),
      q.format,
    );
  }),
);

const webServiceExportSchema = z.object({
  ...exportCommon,
  applicationId: z.string().uuid().optional(),
  protocol: z.string().optional(),
  environmentId: z.string().uuid().optional(),
});

importExportRouter.get(
  "/export/web-services",
  requirePermission("export:run"),
  validate(webServiceExportSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof webServiceExportSchema>;
    const services = await listWebServices({
      q: q.q,
      applicationId: q.applicationId,
      protocol: q.protocol,
      environmentId: q.environmentId,
    });

    await sendExport(
      res,
      "web-services",
      [
        { key: "name", label: "Name", width: 28 },
        { key: "url", label: "URL", width: 40 },
        { key: "protocol", label: "Protocol", width: 12 },
        { key: "port", label: "Port", width: 8 },
        { key: "path", label: "Path", width: 20 },
        { key: "authType", label: "Auth Type", width: 16 },
        { key: "application", label: "Application", width: 24 },
        { key: "asset", label: "Asset", width: 32 },
        { key: "environment", label: "Environment", width: 16 },
        { key: "status", label: "Status", width: 12 },
      ],
      (services as any[]).map((service) => ({
        name: service.name,
        url: service.url,
        protocol: service.protocol,
        port: service.port,
        path: service.path,
        authType: service.authType,
        application: service.application?.name ?? "",
        asset: service.asset?.hostname ?? "",
        environment: service.environment?.name ?? "",
        status: service.status,
      })),
      q.format,
    );
  }),
);

const vmExportSchema = z.object({
  ...exportCommon,
  powerState: z.string().optional(),
  clusterId: z.string().uuid().optional(),
  hypervisorId: z.string().uuid().optional(),
});

importExportRouter.get(
  "/export/vmware/virtual-machines",
  requirePermission("export:run"),
  validate(vmExportSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof vmExportSchema>;
    const result = await listVirtualMachines({
      page: 1,
      pageSize: EXPORT_ROW_LIMIT,
      q: q.q,
      powerState: q.powerState,
      clusterId: q.clusterId,
      hypervisorId: q.hypervisorId,
    });

    await sendExport(
      res,
      "vmware-virtual-machines",
      [
        { key: "hostname", label: "Hostname", width: 36 },
        { key: "displayName", label: "Display Name", width: 28 },
        { key: "powerState", label: "Power State", width: 14 },
        { key: "vcpu", label: "vCPU", width: 8 },
        { key: "memoryGb", label: "Memory (GB)", width: 12 },
        { key: "guestOs", label: "Guest OS", width: 28 },
        { key: "guestOsVersion", label: "Guest OS Version", width: 18 },
        { key: "hypervisor", label: "ESXi Host", width: 32 },
        { key: "cluster", label: "Cluster", width: 22 },
        { key: "datastores", label: "Datastores", width: 28 },
        { key: "provisionedGb", label: "Provisioned (GB)", width: 16 },
        { key: "usedGb", label: "Used (GB)", width: 14 },
        { key: "toolsStatus", label: "Tools", width: 16 },
        { key: "assetCode", label: "Asset Code", width: 16 },
        { key: "assetCategory", label: "Asset Category", width: 18 },
        { key: "biosUuid", label: "BIOS UUID", width: 36 },
        { key: "moRefId", label: "MoRef", width: 18 },
      ],
      (result.items as any[]).map((vm) => ({
        hostname: vm.asset?.hostname ?? "",
        displayName: vm.asset?.displayName ?? "",
        powerState: vm.powerState,
        vcpu: vm.vcpu,
        memoryGb: vm.memoryMb !== null ? Math.round((vm.memoryMb / 1024) * 100) / 100 : null,
        guestOs: vm.guestOs,
        guestOsVersion: vm.guestOsVersion,
        hypervisor: vm.hypervisor?.asset?.hostname ?? "",
        cluster: vm.cluster?.name ?? "",
        datastores: (vm.datastores ?? []).map((entry: any) => entry.datastore?.name).filter(Boolean).join(", "),
        provisionedGb: bytesToGb(vm.provisionedDiskBytes),
        usedGb: bytesToGb(vm.usedDiskBytes),
        toolsStatus: vm.toolsStatus,
        assetCode: vm.asset?.assetCode,
        assetCategory: vm.asset?.assetCategory,
        biosUuid: vm.biosUuid,
        moRefId: vm.moRefId,
      })),
      q.format,
    );
  }),
);

importExportRouter.get(
  "/export/vmware/hosts",
  requirePermission("export:run"),
  validate(z.object(exportCommon), "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as { format: "csv" | "xlsx" };
    const hosts = await listHosts();

    await sendExport(
      res,
      "vmware-hosts",
      [
        { key: "hostname", label: "Hostname", width: 36 },
        { key: "displayName", label: "Display Name", width: 28 },
        { key: "cluster", label: "Cluster", width: 22 },
        { key: "manager", label: "vCenter", width: 24 },
        { key: "version", label: "Version", width: 12 },
        { key: "buildNumber", label: "Build", width: 14 },
        { key: "connectionState", label: "Connection State", width: 18 },
        { key: "cpuModel", label: "CPU Model", width: 28 },
        { key: "cpuCores", label: "CPU Cores", width: 10 },
        { key: "memoryGb", label: "Memory (GB)", width: 12 },
        { key: "vmCount", label: "VMs", width: 8 },
        { key: "primaryIp", label: "Primary IP", width: 16 },
        { key: "managementIp", label: "Management IP", width: 16 },
        { key: "environment", label: "Environment", width: 16 },
        { key: "assetStatus", label: "Asset Status", width: 14 },
        { key: "moRefId", label: "MoRef", width: 18 },
      ],
      (hosts as any[]).map((host) => ({
        hostname: host.asset?.hostname ?? "",
        displayName: host.asset?.displayName ?? "",
        cluster: host.cluster?.name ?? "",
        manager: host.manager?.name ?? "",
        version: host.version,
        buildNumber: host.buildNumber,
        connectionState: host.connectionState,
        cpuModel: host.cpuModel,
        cpuCores: host.cpuCores,
        memoryGb: host.memoryMb !== null ? Math.round((host.memoryMb / 1024) * 100) / 100 : null,
        vmCount: host._count?.virtualMachines ?? host.vmCount ?? 0,
        primaryIp: host.asset?.primaryIp,
        managementIp: host.asset?.managementIp,
        environment: host.asset?.environment?.name ?? "",
        assetStatus: host.asset?.status,
        moRefId: host.moRefId,
      })),
      q.format,
    );
  }),
);

importExportRouter.get(
  "/export/vmware/clusters",
  requirePermission("export:run"),
  validate(z.object(exportCommon), "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as { format: "csv" | "xlsx" };
    const clusters = await listClusters();

    await sendExport(
      res,
      "vmware-clusters",
      [
        { key: "name", label: "Cluster", width: 28 },
        { key: "datacenter", label: "Datacenter", width: 24 },
        { key: "manager", label: "vCenter", width: 24 },
        { key: "haEnabled", label: "HA", width: 10 },
        { key: "drsEnabled", label: "DRS", width: 10 },
        { key: "hosts", label: "Hosts", width: 8 },
        { key: "vms", label: "VMs", width: 8 },
        { key: "datastores", label: "Datastores", width: 12 },
        { key: "cpuCores", label: "CPU Cores", width: 10 },
        { key: "memoryGb", label: "Memory (GB)", width: 12 },
        { key: "moRefId", label: "MoRef", width: 18 },
      ],
      (clusters as any[]).map((cluster) => ({
        name: cluster.name,
        datacenter: cluster.datacenter?.name ?? "",
        manager: cluster.datacenter?.manager?.name ?? "",
        haEnabled: cluster.haEnabled ? "Enabled" : "Disabled",
        drsEnabled: cluster.drsEnabled ? "Enabled" : "Disabled",
        hosts: cluster._count?.hypervisors ?? cluster.hostCount ?? 0,
        vms: cluster._count?.virtualMachines ?? 0,
        datastores: cluster._count?.datastores ?? 0,
        cpuCores: cluster.cpuCores,
        memoryGb: cluster.memoryMb !== null ? Math.round((cluster.memoryMb / 1024) * 100) / 100 : null,
        moRefId: cluster.moRefId,
      })),
      q.format,
    );
  }),
);

importExportRouter.get(
  "/export/vmware/datacenters",
  requirePermission("export:run"),
  validate(z.object(exportCommon), "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as { format: "csv" | "xlsx" };
    const datacenters = await listDatacenters();

    await sendExport(
      res,
      "vmware-datacenters",
      [
        { key: "name", label: "Datacenter", width: 28 },
        { key: "manager", label: "vCenter", width: 24 },
        { key: "endpoint", label: "Endpoint", width: 36 },
        { key: "connectionStatus", label: "Connection State", width: 18 },
        { key: "clusters", label: "Clusters", width: 10 },
        { key: "moRefId", label: "MoRef", width: 18 },
      ],
      (datacenters as any[]).map((datacenter) => ({
        name: datacenter.name,
        manager: datacenter.manager?.name ?? "",
        endpoint: datacenter.manager?.endpoint ?? "",
        connectionStatus: datacenter.manager?.connectionStatus ?? "",
        clusters: datacenter._count?.clusters ?? 0,
        moRefId: datacenter.moRefId,
      })),
      q.format,
    );
  }),
);

importExportRouter.get(
  "/export/vmware/datastores",
  requirePermission("export:run"),
  validate(z.object(exportCommon), "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as { format: "csv" | "xlsx" };
    const datastores = await listDatastores();

    await sendExport(
      res,
      "vmware-datastores",
      [
        { key: "name", label: "Datastore", width: 28 },
        { key: "type", label: "Type", width: 14 },
        { key: "accessType", label: "Access", width: 14 },
        { key: "cluster", label: "Cluster", width: 22 },
        { key: "manager", label: "vCenter", width: 24 },
        { key: "asset", label: "Linked Asset", width: 32 },
        { key: "capacityGb", label: "Capacity (GB)", width: 14 },
        { key: "usedGb", label: "Used (GB)", width: 14 },
        { key: "freeGb", label: "Free (GB)", width: 14 },
        { key: "usagePercent", label: "Usage %", width: 12 },
        { key: "vms", label: "VMs", width: 8 },
        { key: "moRefId", label: "MoRef", width: 18 },
      ],
      (datastores as any[]).map((store) => ({
        name: store.name,
        type: store.type,
        accessType: store.accessType,
        cluster: store.cluster?.name ?? "",
        manager: store.manager?.name ?? "",
        asset: store.asset?.hostname ?? "",
        capacityGb: bytesToGb(store.capacityBytes),
        usedGb: bytesToGb(store.usedBytes),
        freeGb: bytesToGb(store.freeBytes),
        usagePercent: store.usagePercent,
        vms: store._count?.vms ?? 0,
        moRefId: store.moRefId,
      })),
      q.format,
    );
  }),
);

importExportRouter.get(
  "/export/vmware/managers",
  requirePermission("export:run"),
  validate(z.object(exportCommon), "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as { format: "csv" | "xlsx" };
    const managers = await listManagers();

    await sendExport(
      res,
      "vmware-managers",
      [
        { key: "name", label: "vCenter", width: 28 },
        { key: "endpoint", label: "Endpoint", width: 36 },
        { key: "version", label: "Version", width: 12 },
        { key: "managementIp", label: "Management IP", width: 16 },
        { key: "connectionStatus", label: "Connection State", width: 18 },
        { key: "integration", label: "Integration", width: 24 },
        { key: "datacenters", label: "Datacenters", width: 12 },
        { key: "hosts", label: "Hosts", width: 8 },
        { key: "vms", label: "VMs", width: 8 },
        { key: "datastores", label: "Datastores", width: 12 },
      ],
      (managers as any[]).map((manager) => ({
        name: manager.name,
        endpoint: manager.endpoint,
        version: manager.version,
        managementIp: manager.managementIp,
        connectionStatus: manager.connectionStatus,
        integration: manager.integration?.name ?? "",
        datacenters: manager._count?.datacenters ?? 0,
        hosts: manager._count?.hypervisors ?? 0,
        vms: manager._count?.virtualMachines ?? 0,
        datastores: manager._count?.datastores ?? 0,
      })),
      q.format,
    );
  }),
);

// Kubernetes exports ---------------------------------------------------------

const kubernetesExportQuerySchema = z.object({
  ...exportCommon,
  clusterId: z.string().uuid().optional(),
  namespace: z.string().trim().max(253).optional(),
  status: z.string().trim().max(50).optional(),
  kind: z.string().trim().max(50).optional(),
  phase: z.string().trim().max(50).optional(),
});

type KubernetesExportQuery = z.infer<typeof kubernetesExportQuerySchema>;

function kubernetesFilters(q: KubernetesExportQuery) {
  return {
    page: 1,
    pageSize: EXPORT_ROW_LIMIT,
    q: q.q,
    clusterId: q.clusterId,
    namespace: q.namespace,
    status: q.status,
    kind: q.kind,
    phase: q.phase,
  };
}

function listText(value: unknown): string {
  return Array.isArray(value) ? value.filter((entry) => entry !== null && entry !== undefined).join(", ") : "";
}

importExportRouter.get(
  "/export/kubernetes/clusters",
  requirePermission("export:run"),
  validate(kubernetesExportQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as KubernetesExportQuery;
    const clusters = await listKubernetesClusters();
    await sendExport(
      res,
      "kubernetes-clusters",
      [
        { key: "name", label: "Cluster", width: 28 },
        { key: "endpoint", label: "API Endpoint", width: 40 },
        { key: "version", label: "Version", width: 14 },
        { key: "connectionStatus", label: "Connection", width: 16 },
        { key: "nodes", label: "Nodes", width: 8 },
        { key: "namespaces", label: "Namespaces", width: 12 },
        { key: "workloads", label: "Workloads", width: 10 },
        { key: "pods", label: "Pods", width: 8 },
        { key: "services", label: "Services", width: 10 },
        { key: "ingresses", label: "Ingresses", width: 10 },
        { key: "persistentVolumes", label: "PVs", width: 8 },
        { key: "integration", label: "Integration", width: 24 },
        { key: "lastSyncAt", label: "Last Sync", width: 22 },
      ],
      (clusters as any[]).map((cluster) => ({
        name: cluster.name,
        endpoint: cluster.endpoint,
        version: cluster.version,
        connectionStatus: cluster.connectionStatus,
        nodes: cluster._count?.nodes ?? cluster.nodeCount ?? 0,
        namespaces: cluster._count?.namespaces ?? cluster.namespaceCount ?? 0,
        workloads: cluster._count?.workloads ?? cluster.workloadCount ?? 0,
        pods: cluster._count?.pods ?? cluster.podCount ?? 0,
        services: cluster._count?.services ?? cluster.serviceCount ?? 0,
        ingresses: cluster._count?.ingresses ?? cluster.ingressCount ?? 0,
        persistentVolumes: cluster._count?.persistentVolumes ?? cluster.pvCount ?? 0,
        integration: cluster.integration?.name ?? "",
        lastSyncAt: cluster.lastSyncAt?.toISOString?.() ?? "",
      })),
      q.format,
    );
  }),
);

importExportRouter.get(
  "/export/kubernetes/namespaces",
  requirePermission("export:run"),
  validate(kubernetesExportQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as KubernetesExportQuery;
    const namespaces = await listKubernetesNamespaces(q.clusterId);
    await sendExport(
      res,
      "kubernetes-namespaces",
      [
        { key: "name", label: "Namespace", width: 32 },
        { key: "cluster", label: "Cluster", width: 26 },
        { key: "status", label: "Status", width: 14 },
        { key: "workloads", label: "Workloads", width: 10 },
        { key: "pods", label: "Pods", width: 8 },
      ],
      (namespaces as any[]).map((namespace) => ({
        name: namespace.name,
        cluster: namespace.cluster?.name ?? "",
        status: namespace.status,
        workloads: namespace.workloadCount,
        pods: namespace.podCount,
      })),
      q.format,
    );
  }),
);

importExportRouter.get(
  "/export/kubernetes/nodes",
  requirePermission("export:run"),
  validate(kubernetesExportQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as KubernetesExportQuery;
    const result = await listKubernetesNodes(kubernetesFilters(q));
    await sendExport(
      res,
      "kubernetes-nodes",
      [
        { key: "name", label: "Node", width: 32 },
        { key: "cluster", label: "Cluster", width: 26 },
        { key: "status", label: "Status", width: 18 },
        { key: "roles", label: "Roles", width: 22 },
        { key: "version", label: "Kubelet", width: 14 },
        { key: "osImage", label: "OS Image", width: 34 },
        { key: "containerRuntime", label: "Runtime", width: 24 },
        { key: "internalIp", label: "Internal IP", width: 16 },
        { key: "cpuCapacityCores", label: "CPU Cores", width: 10 },
        { key: "memoryCapacityMb", label: "Memory (MB)", width: 12 },
        { key: "podCapacity", label: "Pod Capacity", width: 12 },
        { key: "podCount", label: "Pods", width: 8 },
        { key: "asset", label: "Asset", width: 30 },
      ],
      (result.items as any[]).map((node) => ({
        name: node.name,
        cluster: node.cluster?.name ?? "",
        status: node.status,
        roles: listText(node.roles),
        version: node.version,
        osImage: node.osImage,
        containerRuntime: node.containerRuntime,
        internalIp: node.internalIp,
        cpuCapacityCores: node.cpuCapacityCores,
        memoryCapacityMb: node.memoryCapacityMb,
        podCapacity: node.podCapacity,
        podCount: node.podCount,
        asset: node.asset?.hostname ?? "",
      })),
      q.format,
    );
  }),
);

importExportRouter.get(
  "/export/kubernetes/workloads",
  requirePermission("export:run"),
  validate(kubernetesExportQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as KubernetesExportQuery;
    const result = await listKubernetesWorkloads(kubernetesFilters(q));
    await sendExport(
      res,
      "kubernetes-workloads",
      [
        { key: "kind", label: "Kind", width: 14 },
        { key: "namespace", label: "Namespace", width: 24 },
        { key: "name", label: "Workload", width: 34 },
        { key: "status", label: "Status", width: 16 },
        { key: "replicasDesired", label: "Desired", width: 10 },
        { key: "replicasReady", label: "Ready", width: 8 },
        { key: "replicasAvailable", label: "Available", width: 10 },
        { key: "images", label: "Images", width: 50 },
        { key: "pods", label: "Pods", width: 8 },
        { key: "asset", label: "Asset", width: 30 },
      ],
      (result.items as any[]).map((workload) => ({
        kind: workload.kind,
        namespace: workload.namespace,
        name: workload.name,
        status: workload.status,
        replicasDesired: workload.replicasDesired,
        replicasReady: workload.replicasReady,
        replicasAvailable: workload.replicasAvailable,
        images: listText(workload.images),
        pods: workload._count?.pods ?? 0,
        asset: workload.asset?.hostname ?? "",
      })),
      q.format,
    );
  }),
);

importExportRouter.get(
  "/export/kubernetes/pods",
  requirePermission("export:run"),
  validate(kubernetesExportQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as KubernetesExportQuery;
    const result = await listKubernetesPods(kubernetesFilters(q));
    await sendExport(
      res,
      "kubernetes-pods",
      [
        { key: "namespace", label: "Namespace", width: 24 },
        { key: "name", label: "Pod", width: 40 },
        { key: "phase", label: "Phase", width: 12 },
        { key: "node", label: "Node", width: 30 },
        { key: "workload", label: "Workload", width: 34 },
        { key: "podIp", label: "Pod IP", width: 16 },
        { key: "restartCount", label: "Restarts", width: 10 },
        { key: "qosClass", label: "QoS", width: 14 },
        { key: "cpuRequestMillicores", label: "CPU Request (m)", width: 16 },
        { key: "memoryRequestMb", label: "Memory Request (MB)", width: 18 },
        { key: "images", label: "Images", width: 50 },
      ],
      (result.items as any[]).map((pod) => ({
        namespace: pod.namespace,
        name: pod.name,
        phase: pod.phase,
        node: pod.node?.name ?? "",
        workload: pod.workload ? `${pod.workload.kind} ${pod.workload.name}` : "",
        podIp: pod.podIp,
        restartCount: pod.restartCount,
        qosClass: pod.qosClass,
        cpuRequestMillicores: pod.cpuRequestMillicores,
        memoryRequestMb: pod.memoryRequestMb,
        images: listText(pod.images),
      })),
      q.format,
    );
  }),
);

importExportRouter.get(
  "/export/kubernetes/services",
  requirePermission("export:run"),
  validate(kubernetesExportQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as KubernetesExportQuery;
    const result = await listKubernetesServices(kubernetesFilters(q));
    await sendExport(
      res,
      "kubernetes-services",
      [
        { key: "namespace", label: "Namespace", width: 24 },
        { key: "name", label: "Service", width: 34 },
        { key: "type", label: "Type", width: 14 },
        { key: "clusterIp", label: "Cluster IP", width: 18 },
        { key: "externalIps", label: "External IPs", width: 24 },
        { key: "ports", label: "Ports", width: 30 },
      ],
      (result.items as any[]).map((service) => ({
        namespace: service.namespace,
        name: service.name,
        type: service.type,
        clusterIp: service.clusterIp,
        externalIps: listText(service.externalIps),
        ports: listText(
          (Array.isArray(service.ports) ? service.ports : []).map((port: Record<string, unknown>) =>
            [port.port, port.protocol, port.targetPort ? `→${port.targetPort}` : null].filter(Boolean).join("/"),
          ),
        ),
      })),
      q.format,
    );
  }),
);

importExportRouter.get(
  "/export/kubernetes/ingresses",
  requirePermission("export:run"),
  validate(kubernetesExportQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as KubernetesExportQuery;
    const result = await listKubernetesIngresses(kubernetesFilters(q));
    await sendExport(
      res,
      "kubernetes-ingresses",
      [
        { key: "namespace", label: "Namespace", width: 24 },
        { key: "name", label: "Ingress", width: 34 },
        { key: "className", label: "Class", width: 18 },
        { key: "hosts", label: "Hosts", width: 40 },
        { key: "tls", label: "TLS", width: 40 },
      ],
      (result.items as any[]).map((ingress) => ({
        namespace: ingress.namespace,
        name: ingress.name,
        className: ingress.className,
        hosts: listText(ingress.hosts),
        tls: listText(
          (Array.isArray(ingress.tls) ? ingress.tls : []).map((entry: { hosts?: string[]; secretName?: string | null }) =>
            `${listText(entry.hosts)}${entry.secretName ? ` (${entry.secretName})` : ""}`,
          ),
        ),
      })),
      q.format,
    );
  }),
);

importExportRouter.get(
  "/export/kubernetes/persistent-volumes",
  requirePermission("export:run"),
  validate(kubernetesExportQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as KubernetesExportQuery;
    const result = await listKubernetesPersistentVolumes(kubernetesFilters(q));
    await sendExport(
      res,
      "kubernetes-persistent-volumes",
      [
        { key: "name", label: "Persistent Volume", width: 34 },
        { key: "capacityGb", label: "Capacity (GB)", width: 14 },
        { key: "accessModes", label: "Access Modes", width: 24 },
        { key: "reclaimPolicy", label: "Reclaim", width: 12 },
        { key: "status", label: "Status", width: 14 },
        { key: "storageClass", label: "Storage Class", width: 24 },
        { key: "claim", label: "Claim", width: 34 },
      ],
      (result.items as any[]).map((volume) => ({
        name: volume.name,
        capacityGb: bytesToGb(volume.capacityBytes),
        accessModes: listText(volume.accessModes),
        reclaimPolicy: volume.reclaimPolicy,
        status: volume.status,
        storageClass: volume.storageClass,
        claim: volume.claimNamespace ? `${volume.claimNamespace}/${volume.claimName}` : (volume.claimName ?? ""),
      })),
      q.format,
    );
  }),
);

importExportRouter.get(
  "/export/kubernetes/persistent-volume-claims",
  requirePermission("export:run"),
  validate(kubernetesExportQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as KubernetesExportQuery;
    const result = await listKubernetesPersistentVolumeClaims(kubernetesFilters(q));
    await sendExport(
      res,
      "kubernetes-persistent-volume-claims",
      [
        { key: "namespace", label: "Namespace", width: 24 },
        { key: "name", label: "Claim", width: 34 },
        { key: "status", label: "Status", width: 14 },
        { key: "volumeName", label: "Volume", width: 34 },
        { key: "capacityGb", label: "Capacity (GB)", width: 14 },
        { key: "accessModes", label: "Access Modes", width: 24 },
        { key: "storageClass", label: "Storage Class", width: 24 },
      ],
      (result.items as any[]).map((claim) => ({
        namespace: claim.namespace,
        name: claim.name,
        status: claim.status,
        volumeName: claim.volumeName,
        capacityGb: bytesToGb(claim.capacityBytes),
        accessModes: listText(claim.accessModes),
        storageClass: claim.storageClass,
      })),
      q.format,
    );
  }),
);

export { TEMPLATES };
