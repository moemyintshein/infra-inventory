import type { Integration } from "@prisma/client";
import { UnprocessableError } from "../../../lib/errors";
import { fetchWithTlsPolicy } from "../../../lib/tls-fetch";
import type { DiscoveredHost, DiscoveryContext, DiscoveryProvider } from "../types";

interface AnsibleConfig {
  jobTemplateId?: number | string;
  inventoryId?: number | string;
  limit?: string;
  timeoutSeconds?: number;
  pollIntervalSeconds?: number;
  /** Opt out of TLS certificate verification for self-signed AWX/AAP endpoints. */
  skipTlsVerify?: boolean;
}

interface AwxJob {
  id: number;
  status: string;
  failed?: boolean;
}

interface AwxLaunchResponse {
  job?: number;
}

interface JsonFactDocument {
  hosts?: unknown;
}

function configOf(integration: Integration): AnsibleConfig {
  const config = (integration.config ?? {}) as AnsibleConfig;
  if (config.jobTemplateId === undefined || config.jobTemplateId === null || String(config.jobTemplateId).trim() === "") {
    throw new UnprocessableError("Ansible integrations require config.jobTemplateId");
  }
  return config;
}

function authHeaders(context: DiscoveryContext): Record<string, string> {
  const headers: Record<string, string> = {
    accept: "application/json",
    "content-type": "application/json",
  };
  if (context.credential) {
    if (context.credential.type === "token") {
      headers.authorization = `Bearer ${context.credential.secret}`;
    } else if (context.credential.username) {
      headers.authorization = `Basic ${Buffer.from(`${context.credential.username}:${context.credential.secret}`).toString("base64")}`;
    }
  }
  return headers;
}

function requestSignal(context: DiscoveryContext, timeoutMs: number): AbortSignal {
  return AbortSignal.any([context.signal, AbortSignal.timeout(timeoutMs)]);
}

async function sleep(ms: number, signal: AbortSignal): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    const abort = () => {
      clearTimeout(timer);
      reject(new DOMException("Discovery cancelled", "AbortError"));
    };
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
  });
}

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("The AWX job produced no stdout");

  try {
    return JSON.parse(trimmed);
  } catch {
    // Playbooks often emit a banner or task output around the JSON document.
    const start = Math.min(...[trimmed.indexOf("{"), trimmed.indexOf("[")].filter((index) => index >= 0));
    const end = Math.max(trimmed.lastIndexOf("}"), trimmed.lastIndexOf("]"));
    if (Number.isFinite(start) && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1));
    }
    throw new Error("The AWX job did not return a JSON fact document");
  }
}

function parseHosts(value: unknown): DiscoveredHost[] {
  const document = value as JsonFactDocument;
  const hosts = Array.isArray(document) ? document : document?.hosts;
  if (!Array.isArray(hosts)) {
    throw new Error("The AWX fact document must contain a hosts array");
  }

  return hosts.map((host, index) => {
    if (!host || typeof host !== "object") {
      throw new Error(`hosts[${index}] must be an object`);
    }
    const row = host as Record<string, unknown>;
    if (typeof row.hostname !== "string" || row.hostname.trim() === "") {
      throw new Error(`hosts[${index}] must include a non-empty hostname`);
    }
    return {
      externalId:
        typeof row.externalId === "string" && row.externalId.trim() !== ""
          ? row.externalId.trim()
          : row.hostname.trim(),
      hostname: row.hostname.trim(),
      assetTypeSlug: typeof row.assetTypeSlug === "string" ? row.assetTypeSlug : "physical_server",
      source: "ansible",
      fields: (row.fields && typeof row.fields === "object" ? row.fields : {}) as DiscoveredHost["fields"],
      operatingSystem: row.operatingSystem as DiscoveredHost["operatingSystem"],
      serverDetail: row.serverDetail as DiscoveredHost["serverDetail"],
      interfaces: row.interfaces as DiscoveredHost["interfaces"],
      ipAddresses: row.ipAddresses as DiscoveredHost["ipAddresses"],
      services: row.services as DiscoveredHost["services"],
      ports: row.ports as DiscoveredHost["ports"],
    };
  });
}

export const ansibleProvider: DiscoveryProvider = {
  type: "ansible",

  validate(integration) {
    configOf(integration);
    if (!integration.endpoint) {
      throw new UnprocessableError("Ansible integrations require an AWX/AAP endpoint");
    }
  },

  async discover(context) {
    const integration = context.integration;
    const config = configOf(integration);
    const base = (integration.endpoint ?? "").replace(/\/+$/, "");
    if (!base) throw new UnprocessableError("Ansible integrations require an AWX/AAP endpoint");

    const timeoutSeconds = Math.min(Math.max(config.timeoutSeconds ?? 900, 30), 86_400);
    const pollIntervalMs = Math.min(Math.max((config.pollIntervalSeconds ?? 5) * 1000, 1000), 60_000);
    const headers = authHeaders(context);

    const launchBody: Record<string, unknown> = {};
    if (config.inventoryId !== undefined && config.inventoryId !== null && String(config.inventoryId).trim() !== "") {
      launchBody.inventory = Number(config.inventoryId);
    }
    if (config.limit) launchBody.limit = config.limit;

    const launchResponse = await fetchWithTlsPolicy(`${base}/api/v2/job_templates/${config.jobTemplateId}/launch/`, {
      method: "POST",
      headers,
      body: JSON.stringify(launchBody),
      signal: requestSignal(context, 30_000),
      redirect: "manual",
    }, config.skipTlsVerify === true);
    if (!launchResponse.ok) {
      const body = await launchResponse.text().catch(() => "");
      throw new Error(`AWX rejected the job launch (HTTP ${launchResponse.status})${body ? `: ${body.slice(0, 300)}` : ""}`);
    }
    const launch = (await launchResponse.json()) as AwxLaunchResponse;
    if (!launch.job) throw new Error("AWX did not return a job id");

    const deadline = Date.now() + timeoutSeconds * 1000;
    let job: AwxJob | null = null;

    while (Date.now() < deadline) {
      if (await context.isCancelled()) {
        await fetchWithTlsPolicy(`${base}/api/v2/jobs/${launch.job}/cancel/`, {
          method: "POST",
          headers,
          signal: AbortSignal.timeout(15_000),
        }, config.skipTlsVerify === true).catch(() => undefined);
        throw new DOMException("Discovery cancelled", "AbortError");
      }

      const response = await fetchWithTlsPolicy(`${base}/api/v2/jobs/${launch.job}/`, {
        method: "GET",
        headers,
        signal: requestSignal(context, 30_000),
        redirect: "manual",
      }, config.skipTlsVerify === true);
      if (!response.ok) {
        throw new Error(`AWX job status request failed (HTTP ${response.status})`);
      }
      job = (await response.json()) as AwxJob;

      if (job.status === "successful") break;
      if (["failed", "error", "canceled"].includes(job.status)) {
        throw new Error(`AWX job ${launch.job} finished with status "${job.status}"`);
      }

      await sleep(pollIntervalMs, context.signal);
    }

    if (!job || job.status !== "successful") {
      throw new Error(`AWX job ${launch.job} did not finish within ${timeoutSeconds} seconds`);
    }

    const stdoutResponse = await fetchWithTlsPolicy(`${base}/api/v2/jobs/${launch.job}/stdout/?format=txt`, {
      method: "GET",
      headers,
      signal: requestSignal(context, 60_000),
      redirect: "manual",
    }, config.skipTlsVerify === true);
    if (!stdoutResponse.ok) {
      throw new Error(`AWX stdout request failed (HTTP ${stdoutResponse.status})`);
    }

    return parseHosts(extractJson(await stdoutResponse.text()));
  },
};
