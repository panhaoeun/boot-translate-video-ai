const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export interface ApiError {
  detail: string;
}

class ApiClient {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private getToken(): string | null {
    if (typeof window === "undefined") return null;
    return localStorage.getItem("access_token");
  }

  async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const token = this.getToken();
    const headers: HeadersInit = {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    };
    if (token) {
      (headers as Record<string, string>)["Authorization"] = `Bearer ${token}`;
    }

    const response = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers,
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({ detail: "Request failed" }));
      const detail = errorBody.detail;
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

  async uploadChunk(uploadId: string, chunkIndex: number, blob: Blob) {
    const token = this.getToken();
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

    if (!response.ok) throw new Error("Chunk upload failed");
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
  status: string;
  jobs?: { id: string; type: string; status: string; progress: number }[];
}

export interface Voice {
  id: string;
  name: string;
  description: string | null;
  type: string;
  prompt: string | null;
  language: string | null;
}
