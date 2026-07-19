"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "./sidebar";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/auth-store";

export function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const setAuth = useAuthStore((s) => s.setAuth);
  const clearAuth = useAuthStore((s) => s.clearAuth);
  const hasHydrated = useAuthStore((s) => s.hasHydrated);
  const setHasHydrated = useAuthStore((s) => s.setHasHydrated);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Ensure hydration flag flips even if persist callback was missed.
    if (!hasHydrated) {
      const timer = window.setTimeout(() => {
        if (!useAuthStore.getState().hasHydrated) {
          setHasHydrated(true);
        }
      }, 50);
      return () => window.clearTimeout(timer);
    }
  }, [hasHydrated, setHasHydrated]);

  useEffect(() => {
    if (!hasHydrated) return;

    let cancelled = false;

    const ensureSession = async () => {
      const access = localStorage.getItem("access_token");
      const refresh = localStorage.getItem("refresh_token");

      if (!access && !refresh) {
        clearAuth();
        router.replace("/login");
        return;
      }

      try {
        const me = await api.get<{
          id: string;
          email: string;
          name: string | null;
          avatar_url: string | null;
          role: string;
        }>("/api/v1/auth/me");
        if (cancelled) return;

        const nextAccess = localStorage.getItem("access_token") || access || "";
        const nextRefresh = localStorage.getItem("refresh_token") || refresh || "";
        if (nextAccess && nextRefresh) {
          setAuth(me, nextAccess, nextRefresh);
        }
        setReady(true);
      } catch {
        if (cancelled) return;
        clearAuth();
        router.replace("/login");
      }
    };

    void ensureSession();
    return () => {
      cancelled = true;
    };
  }, [hasHydrated, clearAuth, setAuth, router]);

  if (!hasHydrated || !ready) {
    return (
      <div className="nest-bg flex min-h-screen items-center justify-center">
        <p className="text-sm text-[#888888]">Checking session…</p>
      </div>
    );
  }

  return (
    <div className="nest-bg flex min-h-screen">
      <Sidebar />
      <main className="flex-1 overflow-auto border-l border-[#2a2a2a] bg-[#0a0a0a] p-8">
        {children}
      </main>
    </div>
  );
}
