import {
  broadcastSessionEnded,
  getSessionIdleTimeoutMinutes,
  setSessionIdleTimeoutMinutes,
  setSessionNotice,
} from "./session-idle";

const API_BASE = "/api/v1";

let accessToken: string | null = null;
let onUnauthorized: (() => void) | null = null;
let refreshPromise: Promise<RefreshedSession | null> | null = null;

export interface RefreshedSession {
  accessToken: string;
  expiresIn: number;
  idleTimeoutMinutes: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(status: number, code: string, message: string, details?: unknown, requestId?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export interface ApiMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ListResponse<T> {
  data: T[];
  meta: ApiMeta;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

async function parseError(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as {
      error?: { code?: string; message?: string; details?: unknown; requestId?: string };
    };
    return new ApiError(
      response.status,
      body.error?.code ?? "HTTP_ERROR",
      body.error?.message ?? `Request failed with status ${response.status}`,
      body.error?.details,
      body.error?.requestId,
    );
  } catch {
    return new ApiError(response.status, "HTTP_ERROR", `Request failed with status ${response.status}`);
  }
}

async function refreshAccessToken(): Promise<RefreshedSession | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const response = await fetch(`${API_BASE}/auth/refresh`, {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
        });
        if (!response.ok) {
          if (response.status === 401) {
            try {
              const body = (await response.json()) as {
                error?: { message?: string; details?: { reason?: string } };
              };
              if (body.error?.details?.reason === "idle_timeout") {
                const message =
                  body.error.message ?? "Your session expired due to inactivity. Please sign in again.";
                setSessionNotice(message);
                broadcastSessionEnded(message);
              }
            } catch {
              // Ignore malformed error responses.
            }
          }
          return null;
        }
        const body = (await response.json()) as {
          data?: { accessToken?: string; expiresIn?: number; idleTimeoutMinutes?: number };
        };
        if (!body.data?.accessToken) return null;
        accessToken = body.data.accessToken;
        const idleTimeoutMinutes =
          typeof body.data.idleTimeoutMinutes === "number"
            ? body.data.idleTimeoutMinutes
            : getSessionIdleTimeoutMinutes();
        setSessionIdleTimeoutMinutes(idleTimeoutMinutes);
        return {
          accessToken: body.data.accessToken,
          expiresIn: body.data.expiresIn ?? 0,
          idleTimeoutMinutes,
        };
      } catch {
        return null;
      } finally {
        setTimeout(() => {
          refreshPromise = null;
        }, 0);
      }
    })();
  }
  return refreshPromise;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  signal?: AbortSignal;
  isForm?: boolean;
  skipAuthRetry?: boolean;
}

function buildUrl(path: string, query?: RequestOptions["query"]): string {
  const url = `${API_BASE}${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const search = params.toString();
  return search ? `${url}?${search}` : url;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  if (options.body !== undefined && !options.isForm) headers["content-type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method: options.method ?? "GET",
      headers,
      credentials: "include",
      signal: options.signal,
      body:
        options.body === undefined
          ? undefined
          : options.isForm
            ? (options.body as FormData)
            : JSON.stringify(options.body),
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError(0, "NETWORK_ERROR", "Unable to reach the Infra Inventory System API. Check that the server is running.");
  }

  if (response.status === 401 && !options.skipAuthRetry && !path.startsWith("/auth/")) {
    const refreshed = await refreshAccessToken();
    if (refreshed) return request<T>(path, { ...options, skipAuthRetry: true });
    accessToken = null;
    onUnauthorized?.();
    throw new ApiError(401, "UNAUTHORIZED", "Your session has expired. Please sign in again.");
  }

  if (!response.ok) throw await parseError(response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const api = {
  get: <T>(path: string, query?: RequestOptions["query"], signal?: AbortSignal) =>
    request<T>(path, { method: "GET", query, signal }),
  post: <T>(path: string, body?: unknown, query?: RequestOptions["query"]) =>
    request<T>(path, { method: "POST", body, query }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: "PUT", body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: "PATCH", body }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
  upload: <T>(path: string, form: FormData, method: "POST" | "PATCH" = "POST") =>
    request<T>(path, { method, body: form, isForm: true }),
  refresh: () => refreshAccessToken(),
};

/** Downloads an authenticated file response and triggers the browser save dialog. */
export async function downloadFile(path: string, query?: RequestOptions["query"]): Promise<void> {
  const headers: Record<string, string> = {};
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  const response = await fetch(buildUrl(path, query), { headers, credentials: "include" });
  if (!response.ok) throw await parseError(response);
  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/.exec(disposition);
  const filename = match?.[1] ?? "download";

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Opens a file inline (used for attachment previews). */
export async function openFile(path: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;
  const response = await fetch(buildUrl(path), { headers, credentials: "include" });
  if (!response.ok) throw await parseError(response);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener,noreferrer");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
