"use client";

/** Session state for the whole app. */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import { api, ApiError } from "@/lib/api";
import { reportError } from "@/lib/client-log";
import type { User } from "@/lib/types";

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (
    email: string,
    password: string,
    name: string,
    companyName: string,
  ) => Promise<User>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  switchCompany: (companyId: string) => Promise<User>;
};

export function homePath(user: User): string {
  if (user.role === "super_admin") return "/platform";
  if (user.accountType === "owner" && !user.company) return "/workspace/empty";
  if (user.company?.status === "suspended") return "/suspended";
  if (user.company?.status === "pending") return "/pending";
  if (user.role === "employee") return "/portal";
  return "/dashboard";
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const me = await api<User>("/api/auth/me");
      setUser(me);
    } catch (error) {
      if (error instanceof ApiError && error.status !== 401) {
        reportError(error, { source: "auth.refresh" });
      }
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await api<User>("/api/auth/me");
        if (!cancelled) setUser(me);
      } catch (error) {
        if (error instanceof ApiError && error.status !== 401)
          reportError(error, { source: "auth.initial" });
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const next = await api<User>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setUser(next);
    return next;
  }, []);

  const register = useCallback(
    async (email: string, password: string, name: string, companyName: string) => {
      const next = await api<User>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ email, password, name, companyName }),
      });
      setUser(next);
      return next;
    },
    [],
  );

  const logout = useCallback(async () => {
    await api<void>("/api/auth/logout", { method: "POST" });
    setUser(null);
  }, []);

  const switchCompany = useCallback(async (companyId: string) => {
    const next = await api<User>("/api/auth/switch-company", {
      method: "POST",
      body: JSON.stringify({ companyId }),
    });
    setUser(next);
    return next;
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, register, logout, refresh, switchCompany }),
    [user, loading, login, register, logout, refresh, switchCompany],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
