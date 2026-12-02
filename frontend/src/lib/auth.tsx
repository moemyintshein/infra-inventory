import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError, setAccessToken, setUnauthorizedHandler } from "./api";
import type { SessionUser, SingleResponse } from "./types";

interface LoginResponse {
  user: SessionUser;
  accessToken: string;
  expiresIn: number;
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

  const loadUser = useCallback(async () => {
    const response = await api.get<SingleResponse<SessionUser>>("/auth/me");
    setUser(response.data);
    return response.data;
  }, []);

  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      try {
        const refreshed = await api.refresh();
        if (!refreshed) {
          if (!cancelled) setStatus("anonymous");
          return;
        }
        const current = await loadUser();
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
  }, [loadUser]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      queryClient.clear();
      setUser(null);
      setStatus("anonymous");
    });
    return () => setUnauthorizedHandler(null);
  }, [queryClient]);

  const applySession = useCallback((session: LoginResponse) => {
    setAccessToken(session.accessToken);
    setUser(session.user);
    setStatus("authenticated");
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const response = await api.post<SingleResponse<LoginResult>>("/auth/login", { email, password }, undefined);
    if ("mfaRequired" in response.data) return response.data;
    applySession(response.data);
    return response.data;
  }, [applySession]);

  const logout = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      // The local session is cleared regardless of the network result.
    }
    queryClient.clear();
    setAccessToken(null);
    setUser(null);
    setStatus("anonymous");
  }, [queryClient]);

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
