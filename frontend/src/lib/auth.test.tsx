import { cleanup, render, screen, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "./auth";
import { setSessionIdleTimeoutMinutes } from "./session-idle";
import type { SessionUser } from "./types";

const mocks = vi.hoisted(() => {
  const user: SessionUser = {
    id: "11111111-1111-4111-8111-111111111111",
    email: "idle@example.test",
    firstName: "Idle",
    lastName: "Tester",
    isActive: true,
    mustChangePassword: false,
    authSource: "local",
    otpEnabled: false,
    roles: [{ id: "role-1", name: "Viewer", slug: "viewer" }],
    permissions: [],
    lastLoginAt: null,
  };

  class ApiError extends Error {
    status: number;

    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  }

  return {
    user,
    ApiError,
    api: {
      get: vi.fn(),
      post: vi.fn(),
      refresh: vi.fn(),
    },
    setAccessToken: vi.fn(),
    setUnauthorizedHandler: vi.fn(),
  };
});

vi.mock("./api", () => ({
  api: mocks.api,
  ApiError: mocks.ApiError,
  setAccessToken: mocks.setAccessToken,
  setUnauthorizedHandler: mocks.setUnauthorizedHandler,
}));

function SessionStatus() {
  const { status, user } = useAuth();
  return <span data-testid="session-status">{`${status}:${user?.email ?? "none"}`}</span>;
}

function renderProvider() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <SessionStatus />
      </AuthProvider>
    </QueryClientProvider>,
  );
}

async function renderAuthenticated() {
  await act(async () => {
    renderProvider();
  });
  expect(screen.getByTestId("session-status").textContent).toBe(
    `authenticated:${mocks.user.email}`,
  );
}

describe("auth idle session handling", () => {
  let now = 0;
  let idleTick: (() => void) | null = null;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    setSessionIdleTimeoutMinutes(60);
    // The real api.refresh() applies the timeout returned by the server; the
    // mocked refresh below bypasses that, so configure it directly.
    setSessionIdleTimeoutMinutes(5);
    now = Date.parse("2026-01-01T00:00:00Z");
    idleTick = null;

    vi.spyOn(Date, "now").mockImplementation(() => now);
    const originalSetInterval = window.setInterval.bind(window);
    vi.spyOn(window, "setInterval").mockImplementation(((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
      if (timeout === 30_000) {
        idleTick = handler as () => void;
        return 1;
      }
      return originalSetInterval(handler, timeout, ...args);
    }) as typeof window.setInterval);

    mocks.api.get.mockReset().mockResolvedValue({ data: mocks.user });
    mocks.api.post.mockReset().mockResolvedValue({ data: {} });
    mocks.api.refresh.mockReset().mockResolvedValue({
      accessToken: "access-token",
      expiresIn: 900,
      idleTimeoutMinutes: 5,
    });
    mocks.setAccessToken.mockReset();
    mocks.setUnauthorizedHandler.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    setSessionIdleTimeoutMinutes(60);
  });

  it("signs out after the configured period without browser activity", async () => {
    await renderAuthenticated();

    now += 5 * 60_000;
    await act(async () => {
      idleTick?.();
    });

    expect(screen.getByTestId("session-status").textContent).toBe("anonymous:none");
    expect(mocks.api.post).toHaveBeenCalledWith("/auth/logout");
    expect(sessionStorage.getItem("iv.session.notice")).toContain("5 minutes of inactivity");
  });

  it("keeps the session alive while the user is active", async () => {
    await renderAuthenticated();

    now += 4 * 60_000;
    await act(async () => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    now += 4 * 60_000;
    await act(async () => {
      idleTick?.();
    });

    expect(screen.getByTestId("session-status").textContent).toBe(
      `authenticated:${mocks.user.email}`,
    );

    now += 60_000;
    await act(async () => {
      idleTick?.();
    });
    expect(screen.getByTestId("session-status").textContent).toBe("anonymous:none");
  });

  it("signs out when another tab ends the shared session", async () => {
    await renderAuthenticated();
    const marker = JSON.stringify({ at: now, message: "Signed out elsewhere" });

    await act(async () => {
      localStorage.setItem("iv.session.ended", marker);
      window.dispatchEvent(new StorageEvent("storage", { key: "iv.session.ended", newValue: marker }));
    });

    expect(screen.getByTestId("session-status").textContent).toBe("anonymous:none");
    expect(sessionStorage.getItem("iv.session.notice")).toBe("Signed out elsewhere");
  });
});
