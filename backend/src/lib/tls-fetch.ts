import https from "node:https";

/**
 * Per-integration TLS policy.
 *
 * Discovery jobs and integration tests run in Node and normally use the global
 * `fetch`. When `config.skipTlsVerify` is enabled the request is re-implemented
 * with `https.request` and `rejectUnauthorized: false`, so the opt-out is
 * scoped to that integration instead of disabling verification process-wide
 * with `NODE_TLS_REJECT_UNAUTHORIZED=0`.
 *
 * This is intended for lab/self-signed endpoints (for example VMware VMCA).
 * Production integrations should trust the issuing CA instead.
 */

export interface TlsPolicyConfig {
  skipTlsVerify?: boolean;
}

export interface TlsConnectionOptions {
  /** Accept self-signed or otherwise untrusted certificates. */
  skipTlsVerify?: boolean;
  /** PEM bundle used as an additional trust anchor for this request only. */
  caPem?: string | null;
}

export function shouldSkipTlsVerify(config: unknown): boolean {
  return Boolean(
    config &&
      typeof config === "object" &&
      (config as TlsPolicyConfig).skipTlsVerify === true,
  );
}

function normalizeHeaders(headers: RequestInit["headers"] | undefined): Record<string, string> {
  if (!headers) return {};
  if (headers instanceof Headers) {
    return Object.fromEntries(headers.entries());
  }
  if (Array.isArray(headers)) {
    return Object.fromEntries(headers);
  }
  return Object.fromEntries(
    Object.entries(headers)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, String(value)]),
  );
}

/**
 * `fetch` with per-request TLS options. HTTPS requests are sent through
 * `https.request` when certificate verification has to be relaxed or a private
 * CA bundle is supplied; all other requests use global `fetch`.
 */
export async function fetchWithTlsOptions(
  url: string,
  init: RequestInit = {},
  options: TlsConnectionOptions = {},
): Promise<Response> {
  if (!url.startsWith("https://") || (!options.skipTlsVerify && !options.caPem)) {
    return fetch(url, init);
  }

  const target = new URL(url);
  const method = init.method ?? "GET";
  const headers = normalizeHeaders(init.headers);
  const body =
    typeof init.body === "string" || init.body instanceof Uint8Array ? init.body : undefined;

  return new Promise<Response>((resolve, reject) => {
    const request = https.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || 443,
        path: `${target.pathname}${target.search}`,
        method,
        headers,
        rejectUnauthorized: options.skipTlsVerify ? false : true,
        ...(options.caPem ? { ca: options.caPem } : {}),
        signal: init.signal ?? undefined,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () => {
          const responseHeaders = new Headers();
          for (const [key, value] of Object.entries(response.headers)) {
            if (Array.isArray(value)) value.forEach((entry) => responseHeaders.append(key, entry));
            else if (value !== undefined) responseHeaders.set(key, value);
          }
          const status = response.statusCode ?? 500;
          // Response forbids a body for null-body statuses (204/205/304).
          const body = status === 204 || status === 205 || status === 304 ? null : Buffer.concat(chunks);
          resolve(
            new Response(body, {
              status,
              statusText: response.statusMessage ?? "",
              headers: responseHeaders,
            }),
          );
        });
      },
    );
    request.on("error", reject);
    if (body) request.write(body);
    request.end();
  });
}

/**
 * `fetch` with an optional per-request TLS verification opt-out. HTTPS
 * requests with `skipTlsVerify` are sent through a custom agent that accepts
 * self-signed/untrusted certificates; all other requests use global `fetch`.
 */
export async function fetchWithTlsPolicy(
  url: string,
  init: RequestInit = {},
  skipTlsVerify = false,
): Promise<Response> {
  return fetchWithTlsOptions(url, init, { skipTlsVerify });
}

function rememberCookies(response: Response, jar: Map<string, string>): void {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const values =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : response.headers.get("set-cookie")
        ? [response.headers.get("set-cookie") as string]
        : [];
  for (const line of values) {
    const [pair] = line.split(";");
    const separator = pair.indexOf("=");
    if (separator > 0) jar.set(pair.slice(0, separator).trim(), pair.slice(separator + 1).trim());
  }
}

function cookieHeader(jar: Map<string, string>): string | undefined {
  if (jar.size === 0) return undefined;
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

/**
 * Like `fetchWithTlsPolicy`, but follows same-origin redirects while keeping a
 * cookie jar. Dell Unity redirects unauthenticated/partially authenticated REST
 * requests through its CAS login and expects the resulting cookies to be sent
 * back on the redirected API request.
 */
export async function fetchWithRedirects(
  url: string,
  init: RequestInit = {},
  options: { skipTlsVerify?: boolean; maxRedirects?: number } = {},
): Promise<Response> {
  const maxRedirects = options.maxRedirects ?? 10;
  const jar = new Map<string, string>();
  let current = url;

  for (let redirect = 0; redirect <= maxRedirects; redirect += 1) {
    const headers = normalizeHeaders(init.headers);
    const cookies = cookieHeader(jar);
    if (cookies) headers.cookie = cookies;

    const response = await fetchWithTlsPolicy(
      current,
      { ...init, headers, redirect: "manual" },
      options.skipTlsVerify,
    );
    rememberCookies(response, jar);

    if (response.status < 300 || response.status >= 400) return response;

    const location = response.headers.get("location");
    if (!location) return response;

    const next = new URL(location, current);
    if (next.origin !== new URL(current).origin) return response;
    current = next.toString();
  }

  throw new Error(`Too many redirects while requesting ${url}`);
}

