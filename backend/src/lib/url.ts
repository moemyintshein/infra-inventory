/**
 * Returns the stable base URL for a provider endpoint.
 *
 * Users often paste a full resource URL (for example
 * `https://powerstore/api/rest/volume`) into the integration endpoint. Provider
 * paths are appended to the base, so an API path in the endpoint would produce
 * duplicated segments. This keeps any reverse-proxy prefix but drops the
 * `/api/...` suffix.
 */
export function apiBaseUrl(endpoint: string): string {
  const trimmed = endpoint.trim().replace(/\/+$/, "");
  if (!trimmed) return trimmed;

  try {
    const url = new URL(trimmed);
    const marker = url.pathname.indexOf("/api/");
    if (marker >= 0) {
      url.pathname = url.pathname.slice(0, marker) || "/";
    }
    return `${url.origin}${url.pathname === "/" ? "" : url.pathname}`.replace(/\/+$/, "");
  } catch {
    return trimmed;
  }
}
