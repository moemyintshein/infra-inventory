import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError, setAccessToken, setUnauthorizedHandler } from "./api";
import type { SessionUser, SingleResponse } from "./types";
import {
  broadcastSessionEnded,
  clearSessionEndedMarker,
  clearSessionIdleState,
  getExpiredPersistedSession,
  getLastActivityAt,
  getSessionEnded,
  getSessionIdleTimeoutMinutes,
  markSessionActivity,
  parseSessionEnded,
  setSessionIdleTimeoutMinutes,
  setSessionNotice,
  SESSION_ENDED_KEY,
} from "./session-idle";

interface LoginResponse {
  user: SessionUser;
  accessToken: string;
  expiresIn: number;
  idleTimeoutMinutes: number;
}

export interface MfaChallengeResponse {
  mfaRequired: true;
  challengeToken: string;
  expiresIn: number;
  mfaEnrollmentRequired: boolean;
}

export type LoginResult = LoginResponse | MfaChallengeResponse;

export interface MfaEnrollmentResult extends LoginResponse {
  recoveryCodes: string[];
}

type AuthStatus = "loading" | "authenticated" | "anonymous";

interface AuthContextValue {
  user: SessionUser | null;
  status: AuthStatus;
  login: (email: string, password: string) => Promise<LoginResult>;
  applySession: (session: LoginResponse) => void;
  logout: () => Promise<void>;
  refreshUser: () => Promise<SessionUser | null>;
  hasPermission: (...permissions: string[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const lastActivityRef = useRef(0);
  const lastPersistRef = useRef(0);
  const idleLogoutRef = useRef(false);

  const loadUser = useCallback(async () => {
    const response = await api.get<SingleResponse<SessionUser>>("/auth/me");
    setUser(response.data);
    return response.data;
  }, []);

  const clearLocalSession = useCallback(() => {
    queryClient.clear();
    setAccessToken(null);
    setUser(null);
    setStatus("anonymous");
  }, [queryClient]);

  const endSession = useCallback(
    async (message: string | null) => {
      try {
        await api.post("/auth/logout");
      } catch {
        // The local session is cleared regardless of the network result.
      }
      clearSessionIdleState();
      broadcastSessionEnded(message);
      if (message) setSessionNotice(message);
      clearLocalSession();
    },
    [clearLocalSession],
  );

  const logout = useCallback(() => endSession(null), [endSession]);

  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      try {
        const ended = getSessionEnded();
        if (ended) {
          if (ended.message) setSessionNotice(ended.message);
          clearSessionIdleState();
          if (!cancelled) setStatus("anonymous");
          return;
        }

        const expired = getExpiredPersistedSession();
        if (expired) {
          await endSession(
            `You were signed out after ${expired.timeoutMinutes} minutes of inactivity.`,
          );
          return;
        }

        const refreshed = await api.refresh();
        if (!refreshed) {
          if (!cancelled) setStatus("anonymous");
          return;
        }
        const current = await loadUser();
        if (getSessionEnded()) {
          clearLocalSession();
          return;
        }
        if (!cancelled) {
          setUser(current);
          setStatus("authenticated");
        }
      } catch {
        if (!cancelled) {
          setAccessToken(null);
          setUser(null);
          setStatus("anonymous");
        }
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [clearLocalSession, endSession, loadUser]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearSessionIdleState();
      queryClient.clear();
      setUser(null);
      setStatus("anonymous");
    });
    return () => setUnauthorizedHandler(null);
  }, [queryClient]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SESSION_ENDED_KEY || !event.newValue) return;
      const ended = parseSessionEnded(event.newValue);
      clearSessionIdleState();
      if (ended?.message) setSessionNotice(ended.message);
      queryClient.clear();
      setAccessToken(null);
      setUser(null);
      setStatus("anonymous");
    };

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [queryClient]);

  useEffect(() => {
    if (status !== "authenticated") return;

    idleLogoutRef.current = false;
    const mountedAt = Date.now();
    lastActivityRef.current = mountedAt;
    lastPersistRef.current = mountedAt;
    markSessionActivity(mountedAt);

    const timeoutMs = () => getSessionIdleTimeoutMinutes() * 60_000;
    const lastActivity = () => Math.max(lastActivityRef.current, getLastActivityAt() ?? 0);

    const expire = async () => {
      if (idleLogoutRef.current) return;
      idleLogoutRef.current = true;
      const minutes = getSessionIdleTimeoutMinutes();
      await endSession(`You were signed out after ${minutes} minutes of inactivity.`);
    };

    const checkIdle = () => {
      const now = Date.now();
      if (now - lastActivity() >= timeoutMs()) void expire();
    };

    const onActivity = () => {
      const now = Date.now();
      if (now - lastActivity() >= timeoutMs()) {
        void expire();
        return;
      }
      lastActivityRef.current = now;
      if (now - lastPersistRef.current >= 2_000) {
        markSessionActivity(now);
        lastPersistRef.current = now;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") onActivity();
      else checkIdle();
    };

    const activityEvents = ["pointerdown", "pointermove", "keydown", "wheel", "scroll"];
    for (const eventName of activityEvents) {
      window.addEventListener(eventName, onActivity, { passive: true, capture: true });
    }
    window.addEventListener("focus", onActivity);
    document.addEventListener("visibilitychange", onVisibilityChange);

    const timer = window.setInterval(checkIdle, 30_000);
    checkIdle();

    return () => {
      for (const eventName of activityEvents) {
        window.removeEventListener(eventName, onActivity, { capture: true });
      }
      window.removeEventListener("focus", onActivity);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.clearInterval(timer);
    };
  }, [status, endSession]);

  const applySession = useCallback((session: LoginResponse) => {
    setAccessToken(session.accessToken);
    setUser(session.user);
    setStatus("authenticated");
    setSessionIdleTimeoutMinutes(session.idleTimeoutMinutes);
    markSessionActivity();
    clearSessionEndedMarker();
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const response = await api.post<SingleResponse<LoginResult>>("/auth/login", { email, password }, undefined);
      if ("mfaRequired" in response.data) return response.data;
      applySession(response.data);
      return response.data;
    },
    [applySession],
  );

  const refreshUser = useCallback(async () => {
    try {
      return await loadUser();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setUser(null);
        setStatus("anonymous");
      }
      return null;
    }
  }, [loadUser]);

  const hasPermission = useCallback(
    (...permissions: string[]) => {
      if (!user) return false;
      if (permissions.length === 0) return true;
      return permissions.some((permission) => user.permissions.includes(permission));
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, login, applySession, logout, refreshUser, hasPermission }),
    [user, status, login, applySession, logout, refreshUser, hasPermission],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside an AuthProvider");
  return context;
}
