import type { DiscoveryContext } from "../types";
import { fetchWithTlsPolicy, shouldSkipTlsVerify } from "../../../lib/tls-fetch";

/**
 * The vSphere Automation REST API only exposes four fields on a host
 * (host, name, connection_state, power_state). CPU totals, memory, firmware
 * version and vendor/model live in the legacy vim (SOAP) API, so this module
 * talks to `/sdk` for host hardware only. Everything else still uses REST.
 */

export interface HostHardware {
  name?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  uuid?: string | null;
  cpuModel?: string | null;
  cpuCores?: number | null;
  cpuThreads?: number | null;
  cpuMhz?: number | null;
  memoryBytes?: number | null;
  version?: string | null;
  buildNumber?: string | null;
}

export interface SoapSession {
  cookie: string;
  close: () => Promise<void>;
}

const HOST_PROPERTIES = [
  "name",
  "summary.hardware.vendor",
  "summary.hardware.model",
  "summary.hardware.uuid",
  "summary.hardware.cpuModel",
  "summary.hardware.cpuMhz",
  "summary.hardware.numCpuCores",
  "summary.hardware.numCpuThreads",
  "summary.hardware.memorySize",
  "config.product.version",
  "config.product.build",
] as const;

const SOAP_ENVELOPE_PREFIX =
  '<?xml version="1.0" encoding="UTF-8"?>' +
  '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" ' +
  'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
  'xmlns:xsd="http://www.w3.org/2001/XMLSchema">' +
  "<soapenv:Body>";

const SOAP_ENVELOPE_SUFFIX = "</soapenv:Body></soapenv:Envelope>";

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (character) => {
    switch (character) {
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "&":
        return "&amp;";
      case '"':
        return "&quot;";
      default:
        return "&apos;";
    }
  });
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&amp;/g, "&");
}

function tagPattern(tag: string, global = false): RegExp {
  const name = `(?:[A-Za-z0-9_.-]+:)?${tag}`;
  return new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, global ? "g" : "");
}

function firstTag(xml: string, tag: string): string | null {
  const match = xml.match(tagPattern(tag));
  return match ? decodeXml(match[1]).trim() : null;
}

function allTags(xml: string, tag: string): string[] {
  return [...xml.matchAll(tagPattern(tag, true))].map((match) => match[1]);
}

function toInteger(value: string | null): number | null {
  if (value === null || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
}

function soapFault(xml: string): string | null {
  if (!/<(?:[A-Za-z0-9_.-]+:)?Fault\b/.test(xml)) return null;
  return firstTag(xml, "faultstring") ?? firstTag(xml, "localizedMessage") ?? "vCenter SOAP request failed";
}

function requestSignal(context: DiscoveryContext, timeoutMs: number): AbortSignal {
  return AbortSignal.any([context.signal, AbortSignal.timeout(timeoutMs)]);
}

async function postSoap(
  context: DiscoveryContext,
  base: string,
  body: string,
  cookie?: string,
  signal?: AbortSignal,
): Promise<{ response: Response; xml: string }> {
  const headers: Record<string, string> = {
    accept: "text/xml, application/xml",
    "content-type": "text/xml; charset=utf-8",
  };
  if (cookie) headers.cookie = cookie;

  const response = await fetchWithTlsPolicy(`${base}/sdk`, {
    method: "POST",
    headers,
    body: SOAP_ENVELOPE_PREFIX + body + SOAP_ENVELOPE_SUFFIX,
    signal: signal ?? requestSignal(context, 60_000),
    redirect: "manual",
  }, shouldSkipTlsVerify(context.integration.config));

  return { response, xml: await response.text() };
}

async function soapRequest(context: DiscoveryContext, base: string, session: SoapSession, body: string): Promise<string> {
  const { response, xml } = await postSoap(context, base, body, session.cookie);
  if (!response.ok) {
    throw new Error(`vCenter SOAP request failed (HTTP ${response.status})${soapFault(xml) ? `: ${soapFault(xml)}` : ""}`);
  }
  const fault = soapFault(xml);
  if (fault) throw new Error(`vCenter SOAP request failed: ${fault}`);
  return xml;
}

function readSetCookies(response: Response): string[] {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") return headers.getSetCookie();
  const single = response.headers.get("set-cookie");
  return single ? [single] : [];
}

function sessionCookie(cookies: string[]): string | null {
  for (const header of cookies) {
    const match = header.match(/(?:^|[;,]\s*)vmware_soap_session=("[^"]*"|[^;,\s]*)/);
    if (match?.[1]) return `vmware_soap_session=${match[1]}`;
  }
  return null;
}

function loginBody(username: string, password: string): string {
  return (
    '<Login xmlns="urn:vim25">' +
    '<_this type="SessionManager">SessionManager</_this>' +
    `<userName>${escapeXml(username)}</userName>` +
    `<password>${escapeXml(password)}</password>` +
    "</Login>"
  );
}

function logoutBody(): string {
  return '<Logout xmlns="urn:vim25"><_this type="SessionManager">SessionManager</_this></Logout>';
}

/**
 * Opens a vim session. Returns null when the credential cannot be used for
 * SOAP (for example a username-less token); callers should treat hardware as
 * unavailable instead of failing discovery.
 */
export async function openSoapSession(context: DiscoveryContext, base: string): Promise<SoapSession | null> {
  const credential = context.credential;
  if (!credential) return null;

  // A pre-existing session token may also be valid for the SOAP endpoint.
  if (credential.type === "token") {
    return { cookie: `vmware_soap_session="${credential.secret}"`, close: async () => undefined };
  }

  if (!credential.username) return null;

  const { response, xml } = await postSoap(context, base, loginBody(credential.username, credential.secret));
  if (!response.ok) {
    throw new Error(`vCenter SOAP login failed (HTTP ${response.status})${soapFault(xml) ? `: ${soapFault(xml)}` : ""}`);
  }
  const fault = soapFault(xml);
  if (fault) throw new Error(`vCenter SOAP login failed: ${fault}`);

  const cookie = sessionCookie(readSetCookies(response));
  if (!cookie) throw new Error("vCenter SOAP login did not return a session cookie");

  return {
    cookie,
    close: async () => {
      await postSoap(context, base, logoutBody(), cookie, AbortSignal.timeout(10_000)).catch(() => undefined);
    },
  };
}

function applyProperty(hardware: HostHardware, name: string, value: string | null): void {
  switch (name) {
    case "name":
      hardware.name = value;
      break;
    case "summary.hardware.vendor":
      hardware.manufacturer = value;
      break;
    case "summary.hardware.model":
      hardware.model = value;
      break;
    case "summary.hardware.uuid":
      hardware.uuid = value;
      break;
    case "summary.hardware.cpuModel":
      hardware.cpuModel = value;
      break;
    case "summary.hardware.cpuMhz":
      hardware.cpuMhz = toInteger(value);
      break;
    case "summary.hardware.numCpuCores":
      hardware.cpuCores = toInteger(value);
      break;
    case "summary.hardware.numCpuThreads":
      hardware.cpuThreads = toInteger(value);
      break;
    case "summary.hardware.memorySize":
      hardware.memoryBytes = toInteger(value);
      break;
    case "config.product.version":
      hardware.version = value;
      break;
    case "config.product.build":
      hardware.buildNumber = value;
      break;
  }
}

/** Parses a RetrievePropertiesEx / ContinueRetrievePropertiesEx response. */
export function parseHostProperties(xml: string): Map<string, HostHardware> {
  const result = new Map<string, HostHardware>();

  for (const block of allTags(xml, "objects")) {
    const hostId = firstTag(block, "obj");
    if (!hostId) continue;

    const hardware: HostHardware = {};
    for (const propertySet of allTags(block, "propSet")) {
      const name = firstTag(propertySet, "name");
      if (name) applyProperty(hardware, name, firstTag(propertySet, "val"));
    }
    result.set(hostId, hardware);
  }

  return result;
}

function retrieveBody(hostIds: string[]): string {
  return (
    '<RetrievePropertiesEx xmlns="urn:vim25">' +
    '<_this type="PropertyCollector">propertyCollector</_this>' +
    "<specSet>" +
    "<propSet>" +
    "<type>HostSystem</type>" +
    "<all>false</all>" +
    HOST_PROPERTIES.map((property) => `<pathSet>${property}</pathSet>`).join("") +
    "</propSet>" +
    hostIds.map((id) => `<objectSet><obj type="HostSystem">${escapeXml(id)}</obj></objectSet>`).join("") +
    "</specSet>" +
    "<options/>" +
    "</RetrievePropertiesEx>"
  );
}

function continueBody(token: string): string {
  return (
    '<ContinueRetrievePropertiesEx xmlns="urn:vim25">' +
    '<_this type="PropertyCollector">propertyCollector</_this>' +
    `<token>${escapeXml(token)}</token>` +
    "</ContinueRetrievePropertiesEx>"
  );
}

/** Fetches CPU, memory, firmware and hardware identity for ESXi hosts by MoRef. */
export async function retrieveHostHardware(
  context: DiscoveryContext,
  base: string,
  session: SoapSession,
  hostIds: string[],
): Promise<Map<string, HostHardware>> {
  const unique = [...new Set(hostIds.filter((id) => Boolean(id)))];
  if (unique.length === 0) return new Map();

  const hardware = new Map<string, HostHardware>();
  let xml = await soapRequest(context, base, session, retrieveBody(unique));
  for (const [id, values] of parseHostProperties(xml)) hardware.set(id, values);

  let token = firstTag(xml, "token");
  for (let page = 0; token && page < 100; page += 1) {
    xml = await soapRequest(context, base, session, continueBody(token));
    for (const [id, values] of parseHostProperties(xml)) {
      hardware.set(id, { ...hardware.get(id), ...values });
    }
    token = firstTag(xml, "token");
  }

  return hardware;
}
