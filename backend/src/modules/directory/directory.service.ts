import type { Request } from "express";
import { Client } from "ldapts";
import type { ConnectionOptions } from "node:tls";
import { prisma } from "../../lib/prisma";
import { decryptSecret, encryptSecret } from "../../lib/crypto";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { BadRequestError, ForbiddenError, UnauthorizedError } from "../../lib/errors";
import { escapeLdapFilter } from "../../lib/ldap-filter";

const CONFIG_ID = "default";
const SEARCH_ATTRIBUTES = [
  "dn",
  "mail",
  "userPrincipalName",
  "sAMAccountName",
  "givenName",
  "sn",
  "displayName",
  "name",
  "memberOf",
  "objectGUID",
  "userAccountControl",
];

export interface DirectoryConfigInput {
  enabled?: boolean;
  url?: string;
  baseDn?: string;
  bindDn?: string;
  bindPassword?: string;
  userFilter?: string;
  startTls?: boolean;
  tlsRejectUnauthorized?: boolean;
  caCertificate?: string | null;
  jitProvision?: boolean;
  defaultRoleId?: string | null;
  groupMappings?: Array<{ groupDn: string; roleId: string }>;
}

export interface DirectoryProfile {
  email: string;
  firstName: string;
  lastName: string;
  displayName: string | null;
  directoryId: string;
  directoryDn: string;
  groups: string[];
  roleIds: string[];
}

export async function getDirectoryConfigView() {
  const [config, roles] = await Promise.all([
    prisma.directoryConfig.findUnique({
      where: { id: CONFIG_ID },
      include: {
        defaultRole: { select: { id: true, name: true, slug: true } },
        groupMappings: { include: { role: { select: { id: true, name: true, slug: true } } } },
      },
    }),
    prisma.role.findMany({ select: { id: true, name: true, slug: true }, orderBy: { name: "asc" } }),
  ]);

  return {
    config: config
      ? {
          enabled: config.enabled,
          url: config.url,
          baseDn: config.baseDn,
          bindDn: config.bindDn,
          bindPasswordConfigured: Boolean(config.encryptedBindPassword),
          userFilter: config.userFilter,
          startTls: config.startTls,
          tlsRejectUnauthorized: config.tlsRejectUnauthorized,
          caCertificate: config.caCertificate,
          jitProvision: config.jitProvision,
          defaultRoleId: config.defaultRoleId,
          defaultRole: config.defaultRole,
          groupMappings: config.groupMappings.map((mapping) => ({
            groupDn: mapping.groupDn,
            roleId: mapping.roleId,
            role: mapping.role,
          })),
          updatedAt: config.updatedAt,
        }
      : {
          enabled: false,
          url: "",
          baseDn: "",
          bindDn: "",
          bindPasswordConfigured: false,
          userFilter: "(&(objectClass=user)(sAMAccountName={{login}}))",
          startTls: false,
          tlsRejectUnauthorized: true,
          caCertificate: null,
          jitProvision: true,
          defaultRoleId: null,
          defaultRole: null,
          groupMappings: [],
          updatedAt: null,
        },
    roles,
  };
}

export async function saveDirectoryConfig(input: DirectoryConfigInput, actor: AuditActor, req: Request) {
  if (input.url && !/^ldaps?:\/\//i.test(input.url)) {
    throw new BadRequestError("Directory URL must start with ldap:// or ldaps://");
  }
  if (input.groupMappings) {
    const roleIds = [...new Set(input.groupMappings.map((mapping) => mapping.roleId))];
    if (roleIds.length > 0) {
      const count = await prisma.role.count({ where: { id: { in: roleIds } } });
      if (count !== roleIds.length) throw new BadRequestError("One or more mapped roles do not exist");
    }
  }

  const existing = await prisma.directoryConfig.findUnique({ where: { id: CONFIG_ID } });
  const encryptedBindPassword = input.bindPassword
    ? encryptSecret(input.bindPassword)
    : existing?.encryptedBindPassword ?? null;

  await prisma.$transaction(async (tx) => {
    await tx.directoryConfig.upsert({
      where: { id: CONFIG_ID },
      create: {
        id: CONFIG_ID,
        enabled: input.enabled ?? false,
        url: input.url ?? "",
        baseDn: input.baseDn ?? "",
        bindDn: input.bindDn ?? "",
        encryptedBindPassword,
        userFilter: input.userFilter || "(&(objectClass=user)(sAMAccountName={{login}}))",
        startTls: input.startTls ?? false,
        tlsRejectUnauthorized: input.tlsRejectUnauthorized ?? true,
        caCertificate: input.caCertificate?.trim() || null,
        jitProvision: input.jitProvision ?? true,
        defaultRoleId: input.defaultRoleId ?? null,
      },
      update: {
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.url !== undefined ? { url: input.url } : {}),
        ...(input.baseDn !== undefined ? { baseDn: input.baseDn } : {}),
        ...(input.bindDn !== undefined ? { bindDn: input.bindDn } : {}),
        ...(input.bindPassword ? { encryptedBindPassword } : {}),
        ...(input.userFilter !== undefined ? { userFilter: input.userFilter || "(&(objectClass=user)(sAMAccountName={{login}}))" } : {}),
        ...(input.startTls !== undefined ? { startTls: input.startTls } : {}),
        ...(input.tlsRejectUnauthorized !== undefined ? { tlsRejectUnauthorized: input.tlsRejectUnauthorized } : {}),
        ...(input.caCertificate !== undefined ? { caCertificate: input.caCertificate?.trim() || null } : {}),
        ...(input.jitProvision !== undefined ? { jitProvision: input.jitProvision } : {}),
        ...(input.defaultRoleId !== undefined ? { defaultRoleId: input.defaultRoleId } : {}),
      },
    });

    if (input.groupMappings) {
      await tx.directoryGroupRoleMapping.deleteMany();
      if (input.groupMappings.length > 0) {
        await tx.directoryGroupRoleMapping.createMany({
          data: input.groupMappings.map((mapping) => ({
            groupDn: mapping.groupDn.trim().slice(0, 500),
            roleId: mapping.roleId,
          })),
        });
      }
    }
  });

  await recordAudit({
    action: "directory.config_updated",
    entityType: "directoryConfig",
    entityId: CONFIG_ID,
    changes: {
      enabled: input.enabled,
      url: input.url,
      baseDn: input.baseDn,
      bindDn: input.bindDn,
      userFilter: input.userFilter,
      startTls: input.startTls,
      tlsRejectUnauthorized: input.tlsRejectUnauthorized,
      jitProvision: input.jitProvision,
      defaultRoleId: input.defaultRoleId,
      groupMappingCount: input.groupMappings?.length,
      bindPasswordChanged: Boolean(input.bindPassword),
    },
    actor,
    req,
  });

  return getDirectoryConfigView();
}

function tlsOptions(config: { tlsRejectUnauthorized: boolean; caCertificate: string | null }): ConnectionOptions {
  return {
    rejectUnauthorized: config.tlsRejectUnauthorized,
    ...(config.caCertificate ? { ca: config.caCertificate } : {}),
  };
}

function clientFor(config: { url: string; tlsRejectUnauthorized: boolean; caCertificate: string | null }) {
  return new Client({
    url: config.url,
    timeout: 10_000,
    connectTimeout: 10_000,
    tlsOptions: tlsOptions(config),
  });
}

async function bindClient(
  config: { url: string; startTls: boolean; tlsRejectUnauthorized: boolean; caCertificate: string | null },
  dn: string,
  password: string,
): Promise<Client> {
  const client = clientFor(config);
  if (config.startTls) {
    await client.startTLS(tlsOptions(config));
  }
  await client.bind(dn, password);
  return client;
}

function first(value: unknown): string | null {
  if (Array.isArray(value)) return value.length > 0 ? first(value[0]) : null;
  if (Buffer.isBuffer(value)) return value.length > 0 ? value.toString("hex") : null;
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function all(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((entry) => first(entry)).filter((entry): entry is string => Boolean(entry));
  const single = first(value);
  return single ? [single] : [];
}

function isDisabledAccount(value: unknown): boolean {
  const raw = first(value);
  if (!raw) return false;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && (parsed & 2) === 2;
}

async function loadConfig() {
  return prisma.directoryConfig.findUnique({
    where: { id: CONFIG_ID },
    include: { groupMappings: true },
  });
}

function attr(entry: Record<string, unknown>, name: string): unknown {
  const key = Object.keys(entry).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  return key ? entry[key] : undefined;
}

function profileFromEntry(entry: Record<string, unknown>, login: string): Omit<DirectoryProfile, "roleIds"> {
  const email = (first(attr(entry, "mail")) ?? first(attr(entry, "userPrincipalName")) ?? (login.includes("@") ? login : "")).toLowerCase();
  if (!email) {
    throw new UnauthorizedError("The directory account has no email or userPrincipalName attribute");
  }
  if (isDisabledAccount(attr(entry, "userAccountControl"))) {
    throw new ForbiddenError("This Active Directory account is disabled");
  }

  const displayName = first(attr(entry, "displayName")) ?? first(attr(entry, "name"));
  const names = (displayName ?? email.split("@")[0] ?? "Directory user").split(/\s+/);
  const firstName = first(attr(entry, "givenName")) ?? names[0] ?? "Directory";
  const lastName = first(attr(entry, "sn")) ?? names.slice(1).join(" ") ?? "";
  const objectGuid = attr(entry, "objectGUID");
  const directoryId =
    first(objectGuid) ??
    first(entry.dn) ??
    email;

  return {
    email,
    firstName,
    lastName: lastName || "User",
    displayName,
    directoryId,
    directoryDn: first(entry.dn) ?? "",
    groups: all(attr(entry, "memberOf")),
  };
}

async function roleIdsForGroups(config: { defaultRoleId: string | null; groupMappings: Array<{ groupDn: string; roleId: string }> }, groups: string[]): Promise<string[]> {
  const groupSet = new Set(groups.map((group) => group.toLowerCase()));
  const mapped = config.groupMappings
    .filter((mapping) => groupSet.has(mapping.groupDn.toLowerCase()))
    .map((mapping) => mapping.roleId);
  if (mapped.length > 0) return [...new Set(mapped)];
  if (config.defaultRoleId) return [config.defaultRoleId];
  const viewer = await prisma.role.findUnique({ where: { slug: "viewer" }, select: { id: true } });
  if (viewer) return [viewer.id];
  throw new UnauthorizedError("No access role is mapped for this directory account");
}

export async function authenticateDirectory(login: string, password: string): Promise<DirectoryProfile> {
  const config = await loadConfig();
  if (!config || !config.enabled) throw new UnauthorizedError("Directory authentication is not enabled");
  if (!config.url || !config.baseDn || !config.bindDn || !config.encryptedBindPassword) {
    throw new UnauthorizedError("Directory authentication is not fully configured");
  }

  const bindPassword = decryptSecret(config.encryptedBindPassword);
  const filterTemplate = config.userFilter || "(&(objectClass=user)(sAMAccountName={{login}}))";
  const filter = filterTemplate
    .replace(/\{\{login\}\}/g, escapeLdapFilter(login))
    .replace(/\{\{username\}\}/g, escapeLdapFilter(login));

  let serviceClient: Client | null = null;
  let userClient: Client | null = null;
  try {
    serviceClient = await bindClient(config, config.bindDn, bindPassword);
    const result = await serviceClient.search(config.baseDn, {
      scope: "sub",
      filter,
      attributes: SEARCH_ATTRIBUTES,
      sizeLimit: 2,
    });
    if (result.searchEntries.length === 0) throw new UnauthorizedError("Invalid directory credentials");
    if (result.searchEntries.length > 1) {
      throw new UnauthorizedError("The directory search matched more than one account");
    }

    const entry = result.searchEntries[0] as unknown as Record<string, unknown>;
    const dn = first(entry.dn);
    if (!dn) throw new UnauthorizedError("The directory account has no distinguished name");

    userClient = await bindClient(config, dn, password);
    const profile = profileFromEntry(entry, login);
    const roleIds = await roleIdsForGroups(config, profile.groups);
    return { ...profile, roleIds };
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) throw error;
    throw new UnauthorizedError("Invalid directory credentials");
  } finally {
    await userClient?.unbind().catch(() => undefined);
    await serviceClient?.unbind().catch(() => undefined);
  }
}

export async function testDirectory(input: { login?: string; password?: string }) {
  const config = await loadConfig();
  if (!config) throw new BadRequestError("Directory configuration has not been saved");
  if (!config.url || !config.baseDn || !config.bindDn || !config.encryptedBindPassword) {
    throw new BadRequestError("Directory URL, base DN, bind DN and bind password are required");
  }

  const bindPassword = decryptSecret(config.encryptedBindPassword);
  let client: Client | null = null;
  try {
    client = await bindClient(config, config.bindDn, bindPassword);
    const base = await client.search(config.baseDn, {
      scope: "base",
      attributes: ["objectClass"],
    });
    const result: Record<string, unknown> = {
      serviceBind: true,
      baseSearch: base.searchEntries.length > 0,
      message: "Service bind and base search succeeded",
    };
    if (input.login && input.password) {
      const profile = await authenticateDirectory(input.login, input.password);
      result.userBind = true;
      result.user = {
        email: profile.email,
        displayName: profile.displayName,
        directoryDn: profile.directoryDn,
        groupCount: profile.groups.length,
        roleCount: profile.roleIds.length,
      };
      result.message = "Service bind, base search and user bind succeeded";
    }
    return result;
  } catch (error) {
    if (error instanceof BadRequestError) throw error;
    throw new BadRequestError(
      error instanceof Error ? `Directory test failed: ${error.message}` : "Directory test failed",
    );
  } finally {
    await client?.unbind().catch(() => undefined);
  }
}
