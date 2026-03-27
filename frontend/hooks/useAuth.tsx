"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import {
  apiPost,
  clearAuthState,
  getAuthState,
  setAuthState,
  type RefreshResponse,
  type TokenResponse,
} from "../lib/api";

export type AuthUser = TokenResponse["user"] | null;

export type AuthSession = {
  sessionId: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  expiresAt: string | null; // ISO timestamp (from session.expiresAt when available)
  requestName: string | null;
  country: string | null;
  user: AuthUser;
};

export type AuthState = {
  session: AuthSession;
  loading: boolean;
  error: string | null;
};

export type UseAuthApi = AuthState & {
  requestToken: (name: string, email: string, country?: string) => Promise<void>;
  verifyToken: (token: string) => Promise<boolean>;
  refreshToken: () => Promise<void>;
  logout: () => void;
};

const SESSION_KEY = "arso.session";

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function readStoredSession(): AuthSession | null {
  if (!isBrowser()) return null;
  const raw = window.localStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthSession;
  } catch {
    return null;
  }
}

function writeStoredSession(session: AuthSession | null) {
  if (!isBrowser()) return;
  if (!session) {
    window.localStorage.removeItem(SESSION_KEY);
    return;
  }
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function redirectTo(path: string) {
  if (!isBrowser()) return;
  window.location.assign(path);
}

function defaultLoginPath(): string {
  return process.env.NEXT_PUBLIC_LOGIN_PATH ?? "/";
}

function isExpired(expiresAtIso: string | null, skewMs = 30_000): boolean {
  if (!expiresAtIso) return false;
  const t = Date.parse(expiresAtIso);
  if (Number.isNaN(t)) return false;
  return t - skewMs <= Date.now();
}

const AuthContext = createContext<UseAuthApi | null>(null);

export function AuthProvider({
  children,
  redirectOnLogout = true,
}: {
  children: React.ReactNode;
  redirectOnLogout?: boolean;
}) {
  const [session, setSession] = useState<AuthSession>(() => ({
    sessionId: null,
    accessToken: null,
    refreshToken: null,
    expiresAt: null,
    requestName: null,
    country: null,
    user: null,
  }));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshTimer = useRef<number | null>(null);
  const inFlightRefresh = useRef<Promise<void> | null>(null);

  const logout = useCallback(() => {
    clearAuthState();
    writeStoredSession(null);
    setSession({
      sessionId: null,
      accessToken: null,
      refreshToken: null,
      expiresAt: null,
      requestName: null,
      country: null,
      user: null,
    });
    setError(null);
    if (redirectOnLogout) redirectTo(defaultLoginPath());
  }, [redirectOnLogout]);

  const refreshToken = useCallback(async () => {
    if (inFlightRefresh.current) return inFlightRefresh.current;

    inFlightRefresh.current = (async () => {
      const state = getAuthState();
      if (!state.refreshToken) throw new Error("Missing refresh token");

      const res = await apiPost<RefreshResponse>("/auth/refresh", { refreshToken: state.refreshToken });
      if (!res?.accessToken) throw new Error("Refresh failed: missing accessToken");

      setAuthState({ accessToken: res.accessToken });
      setSession((prev) => ({ ...prev, accessToken: res.accessToken }));
    })()
      .catch((e) => {
        setError(e instanceof Error ? e.message : "Failed to refresh session");
        logout();
        throw e;
      })
      .finally(() => {
        inFlightRefresh.current = null;
      });

    return inFlightRefresh.current;
  }, [logout]);

  const scheduleAutoRefresh = useCallback(() => {
    if (!isBrowser()) return;
    if (refreshTimer.current) {
      window.clearInterval(refreshTimer.current);
      refreshTimer.current = null;
    }

    refreshTimer.current = window.setInterval(() => {
      const stored = readStoredSession();
      if (!stored?.refreshToken) return;
      if (isExpired(stored.expiresAt)) return;
      void refreshToken();
    }, 10 * 60 * 1000);
  }, [refreshToken]);

  const requestToken = useCallback(
    async (name: string, email: string, country?: string) => {
      setLoading(true);
      setError(null);
      try {
        const data = await apiPost<TokenResponse>("/token", { name, email, country: country?.trim() || undefined });

        setAuthState({
          accessToken: data.accessToken,
          refreshToken: data.refreshToken,
          sessionId: data.session.id,
        });

        const next: AuthSession = {
          sessionId: data.session.id,
          accessToken: data.accessToken,
          refreshToken: data.refreshToken,
          expiresAt: data.session.expiresAt ?? null,
          requestName: name.trim() || null,
          country: country?.trim() || null,
          user: data.user ?? null,
        };

        setSession(next);
        writeStoredSession(next);
        scheduleAutoRefresh();
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Failed to request token";
        setError(msg);
        throw e;
      } finally {
        setLoading(false);
      }
    },
    [scheduleAutoRefresh],
  );

  const verifyToken = useCallback(async (token: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiPost<{
        ok: boolean;
        session?: { id: string; expiresAt?: string };
        accessToken?: string;
        refreshToken?: string;
      }>(
        "/token/validate",
        { token },
      );

      if (!data?.ok) return false;

      const existing = readStoredSession() ?? {
        sessionId: null,
        accessToken: null,
        refreshToken: null,
        expiresAt: null,
        requestName: null,
        country: null,
        user: null,
      };
      const nextSession: AuthSession = {
        ...existing,
        sessionId: data.session?.id ?? existing.sessionId,
        accessToken: data.accessToken ?? existing.accessToken,
        refreshToken: data.refreshToken ?? existing.refreshToken,
        expiresAt: data.session?.expiresAt ?? existing.expiresAt,
      };

      setAuthState({
        sessionId: nextSession.sessionId,
        accessToken: nextSession.accessToken,
        refreshToken: nextSession.refreshToken,
      });
      setSession((prev) => ({
        ...prev,
        sessionId: nextSession.sessionId,
        accessToken: nextSession.accessToken,
        refreshToken: nextSession.refreshToken,
        expiresAt: nextSession.expiresAt,
      }));
      writeStoredSession(nextSession);

      if (nextSession.refreshToken) {
        scheduleAutoRefresh();
      }

      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to verify token";
      setError(msg);
      return false;
    } finally {
      setLoading(false);
    }
  }, [scheduleAutoRefresh]);

  useEffect(() => {
    const stored = readStoredSession();
    const auth = getAuthState();

    if (stored?.accessToken || stored?.refreshToken || stored?.sessionId) {
      setAuthState({
        accessToken: stored.accessToken ?? auth.accessToken,
        refreshToken: stored.refreshToken ?? auth.refreshToken,
        sessionId: stored.sessionId ?? auth.sessionId,
      });
      setSession(stored);
    } else if (auth.accessToken || auth.refreshToken || auth.sessionId) {
      const next: AuthSession = {
        sessionId: auth.sessionId,
        accessToken: auth.accessToken,
        refreshToken: auth.refreshToken,
        expiresAt: null,
        requestName: null,
        country: null,
        user: null,
      };
      setSession(next);
      writeStoredSession(next);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    if (!isBrowser()) return;

    if (session.expiresAt && isExpired(session.expiresAt)) {
      logout();
      return;
    }

    if (session.refreshToken) scheduleAutoRefresh();

    return () => {
      if (refreshTimer.current) window.clearInterval(refreshTimer.current);
      refreshTimer.current = null;
    };
  }, [logout, scheduleAutoRefresh, session.expiresAt, session.refreshToken]);

  const value: UseAuthApi = useMemo(
    () => ({
      session,
      loading,
      error,
      requestToken,
      verifyToken,
      refreshToken,
      logout,
    }),
    [session, loading, error, requestToken, verifyToken, refreshToken, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): UseAuthApi {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}

