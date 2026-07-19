import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { User } from "@/lib/api";

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  hasHydrated: boolean;
  setAuth: (user: User, accessToken: string, refreshToken: string) => void;
  clearAuth: () => void;
  setHasHydrated: (value: boolean) => void;
  isAuthenticated: () => boolean;
}

function syncTokenKeys(accessToken: string | null, refreshToken: string | null) {
  if (typeof window === "undefined") return;
  if (accessToken) localStorage.setItem("access_token", accessToken);
  else localStorage.removeItem("access_token");
  if (refreshToken) localStorage.setItem("refresh_token", refreshToken);
  else localStorage.removeItem("refresh_token");
}

function readFlatTokens(): { accessToken: string | null; refreshToken: string | null } {
  if (typeof window === "undefined") {
    return { accessToken: null, refreshToken: null };
  }
  return {
    accessToken: localStorage.getItem("access_token"),
    refreshToken: localStorage.getItem("refresh_token"),
  };
}

function finishHydration(state?: Partial<AuthState> | null) {
  if (typeof window === "undefined") return;

  const flat = readFlatTokens();
  let access = flat.accessToken;
  let refresh = flat.refreshToken;

  // One-time migration from older persisted token fields.
  if ((!access || !refresh) && state) {
    access = access || state.accessToken || null;
    refresh = refresh || state.refreshToken || null;
    if (access || refresh) {
      syncTokenKeys(access, refresh);
    }
  }

  useAuthStore.setState({
    accessToken: access,
    refreshToken: refresh,
    hasHydrated: true,
  });
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      hasHydrated: false,
      setAuth: (user, accessToken, refreshToken) => {
        syncTokenKeys(accessToken, refreshToken);
        set({ user, accessToken, refreshToken });
      },
      clearAuth: () => {
        syncTokenKeys(null, null);
        set({ user: null, accessToken: null, refreshToken: null });
      },
      setHasHydrated: (value) => set({ hasHydrated: value }),
      isAuthenticated: () => {
        const flat = readFlatTokens();
        return !!(get().accessToken || get().refreshToken || flat.accessToken || flat.refreshToken);
      },
    }),
    {
      name: "voxstudio-auth",
      // Never persist tokens in Zustand — flat localStorage keys are the source of truth.
      // Persisting tokens caused rehydration to overwrite freshly refreshed JWTs.
      partialize: (state) => ({ user: state.user }),
      onRehydrateStorage: () => (state) => {
        finishHydration(state);
      },
    }
  )
);

// Client safety net if persist hydration finishes before React mounts listeners.
if (typeof window !== "undefined") {
  queueMicrotask(() => {
    if (!useAuthStore.getState().hasHydrated && useAuthStore.persist.hasHydrated()) {
      finishHydration(useAuthStore.getState());
    }
  });
}
