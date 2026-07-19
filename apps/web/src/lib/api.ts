const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export interface ApiError {
  detail: string;
}

type TokenPair = {
  access_token: string;
  refresh_token: string;
};

let refreshPromise: Promise<string | null> | null = null;

function readPersistedAuthBlob(): { accessToken?: string | null; refreshToken?: string | null } {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem("voxstudio-auth");
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { state?: { accessToken?: string; refreshToken?: string } };
    return parsed.state || {};
  } catch {
    return {};
  }
}

function readAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("access_token") || readPersistedAuthBlob().accessToken || null;
}

function readRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("refresh_token") || readPersistedAuthBlob().refreshToken || null;
}

function persistTokens(accessToken: string, refreshToken: string) {
  if (typeof window === "undefined") return;
  localStorage.setItem("access_token", accessToken);
  localStorage.setItem("refresh_token", refreshToken);

  void import("@/stores/auth-store").then(({ useAuthStore }) => {
    const state = useAuthStore.getState();
    if (state.user) {
      // setAuth syncs flat keys again (idempotent) and updates memory only.
      state.setAuth(state.user, accessToken, refreshToken);
    } else {
      useAuthStore.setState({ accessToken, refreshToken });
    }
  });
}

function clearAuthStorage() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("access_token");
  localStorage.removeItem("refresh_token");
  void import("@/stores/auth-store").then(({ useAuthStore }) => {
    useAuthStore.getState().clearAuth();
  });
}

function tokenExpiresSoon(token: string, skewSeconds = 30): boolean {
  try {
    const payloadPart = token.split(".")[1];
    if (!payloadPart) return true;
    const json = JSON.parse(atob(payloadPart.replace(/-/g, "+").replace(/_/g, "/")));
    const exp = Number(json.exp);
    if (!Number.isFinite(exp)) return true;
    return exp * 1000 <= Date.now() + skewSeconds * 1000;
  } catch {
    return true;
  }
}

function isAuthFailure(status: number, detail: unknown): boolean {
  if (status !== 401) return false;
  const message = Array.isArray(detail)
    ? detail.map((d: { msg?: string }) => d.msg).filter(Boolean).join(", ")
    : String(detail || "");
  return /token|unauthorized|authentication|expired|invalid/i.test(message) || !message;
}

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const refreshToken = readRefreshToken();
    if (!refreshToken) return null;

    try {
      const response = await fetch(`${API_URL}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });

      if (!response.ok) {
        clearAuthStorage();
        return null;
      }

      const tokens = (await response.json()) as TokenPair;
      if (!tokens.access_token || !tokens.refresh_token) {
        clearAuthStorage();
        return null;
      }
      persistTokens(tokens.access_token, tokens.refresh_token);
      return tokens.access_token;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

async function ensureAccessToken(): Promise<string | null> {
  const current = readAccessToken();
  if (current && !tokenExpiresSoon(current)) {
    return current;
  }
  if (!readRefreshToken()) {
    return current;
  }
  return (await refreshAccessToken()) || current;
}

class ApiClient {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private async parseError(response: Response): Promise<string> {
    const errorBody = await response.json().catch(() => ({ detail: "Request failed" }));
    const detail = errorBody.detail;
    if (Array.isArray(detail)) {
      return detail.map((d: { msg?: string }) => d.msg).filter(Boolean).join(", ") || `HTTP ${response.status}`;
    }
    return detail || `HTTP ${response.status}`;
  }

  private redirectToLogin() {
    if (typeof window === "undefined") return;
    if (window.location.pathname.startsWith("/login")) return;
    window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
  }

  async request<T>(path: string, options: RequestInit = {}, retried = false): Promise<T> {
    const isAuthPath =
      path.includes("/auth/login") ||
      path.includes("/auth/register") ||
      path.includes("/auth/refresh");

    const token = isAuthPath ? readAccessToken() : await ensureAccessToken();
    const headers: Record<string, string> = {
      ...((options.headers as Record<string, string>) || {}),
    };

    // Avoid forcing JSON content-type on FormData / empty bodies.
    if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers,
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({ detail: "Request failed" }));
      const detail = errorBody.detail;

      if (!retried && !isAuthPath && isAuthFailure(response.status, detail)) {
        const newToken = await refreshAccessToken();
        if (newToken) {
          return this.request<T>(path, options, true);
        }
        this.redirectToLogin();
      }

      const message = Array.isArray(detail)
        ? detail.map((d: { msg?: string }) => d.msg).filter(Boolean).join(", ")
        : detail || `HTTP ${response.status}`;
      throw new Error(message);
    }

    if (response.status === 204) return undefined as T;
    return response.json();
  }

  get<T>(path: string) {
    return this.request<T>(path);
  }

  post<T>(path: string, body?: unknown) {
    return this.request<T>(path, { method: "POST", body: JSON.stringify(body) });
  }

  put<T>(path: string, body?: unknown) {
    return this.request<T>(path, { method: "PUT", body: JSON.stringify(body) });
  }

  patch<T>(path: string, body?: unknown) {
    return this.request<T>(path, { method: "PATCH", body: JSON.stringify(body) });
  }

  delete(path: string) {
    return this.request<void>(path, { method: "DELETE" });
  }

  async uploadChunk(
    uploadId: string,
    chunkIndex: number,
    blob: Blob,
    retried = false
  ): Promise<{ upload_id: string; uploaded_chunks: number[]; complete: boolean }> {
    const token = await ensureAccessToken();
    const formData = new FormData();
    formData.append("file", blob);

    const response = await fetch(
      `${this.baseUrl}/api/v1/uploads/${uploadId}/chunks/${chunkIndex}`,
      {
        method: "PUT",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      }
    );

    if (!response.ok) {
      if (!retried && response.status === 401) {
        const newToken = await refreshAccessToken();
        if (newToken) {
          return this.uploadChunk(uploadId, chunkIndex, blob, true);
        }
        this.redirectToLogin();
      }
      throw new Error(await this.parseError(response).catch(() => "Chunk upload failed"));
    }
    return response.json();
  }
}

export const api = new ApiClient(API_URL);

export interface User {
  id: string;
  email: string;
  name: string | null;
  avatar_url: string | null;
  role: string;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface Project {
  id: string;
  workspace_id: string;
  name: string;
  description: string | null;
  created_at: string;
}

export interface Video {
  id: string;
  project_id: string;
  title: string;
  status: string;
  duration: number | null;
  width: number | null;
  height: number | null;
  assets?: { id: string; type: string; download_url?: string }[];
  jobs?: { id: string; type: string; status: string; progress: number; error?: string | null }[];
}

export interface Translation {
  id: string;
  project_id: string;
  video_id: string;
  source_lang: string;
  target_lang: string;
  voice_id?: string | null;
  status: string;
  transcript?: unknown;
  translated_text?: unknown;
  jobs?: { id: string; type: string; status: string; progress: number }[];
}

export interface Voice {
  id: string;
  name: string;
  description: string | null;
  type: string;
  prompt: string | null;
  language: string | null;
  metadata?: {
    persona?: string;
    gender?: string;
    emotion?: string;
    age?: string;
  } | null;
}
