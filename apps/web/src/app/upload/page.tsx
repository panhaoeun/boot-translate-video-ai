"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useDropzone } from "react-dropzone";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Upload,
  Link as LinkIcon,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import Link from "next/link";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type Project, type Video } from "@/lib/api";
import { cn } from "@/lib/utils";

const CHUNK_SIZE = 5 * 1024 * 1024;

const EXAMPLE_URLS = [
  {
    label: "YouTube short link",
    url: "https://youtu.be/RytEksWMrm4?si=Gkk2dMZJnMG71P_x",
    platform: "youtube",
  },
  {
    label: "YouTube watch",
    url: "https://www.youtube.com/watch?v=RytEksWMrm4",
    platform: "youtube",
  },
  {
    label: "Direct MP4",
    url: "https://example.com/sample.mp4",
    platform: "direct",
  },
];

interface ImportResponse {
  video_id: string;
  job_id: string;
  status: string;
  platform: string;
  title: string;
  source_url: string;
}

function detectPlatform(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host.includes("youtu.be") || host.includes("youtube.com")) return "youtube";
    if (host.includes("tiktok.com")) return "tiktok";
    if (host.includes("facebook.com") || host.includes("fb.watch")) return "facebook";
    if (host.includes("instagram.com")) return "instagram";
    if (host.includes("vimeo.com")) return "vimeo";
    if (/\.(mp4|webm|mov)(\?|$)/i.test(url)) return "direct";
    return "unknown";
  } catch {
    return "";
  }
}

function platformLabel(platform: string) {
  const labels: Record<string, string> = {
    youtube: "YouTube",
    tiktok: "TikTok",
    facebook: "Facebook",
    instagram: "Instagram",
    vimeo: "Vimeo",
    direct: "Direct media",
    hls: "HLS stream",
    unknown: "Webpage / other",
  };
  return labels[platform] || platform;
}

export default function UploadPage() {
  return (
    <Suspense fallback={<DashboardLayout><p className="text-[#888888]">Loading…</p></DashboardLayout>}>
      <UploadPageContent />
    </Suspense>
  );
}

function UploadPageContent() {
  const queryClient = useQueryClient();
  const searchParams = useSearchParams();
  const [projectId, setProjectId] = useState(searchParams.get("project") || "");
  const [importUrl, setImportUrl] = useState("");
  const [importTitle, setImportTitle] = useState("");
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [importedVideoId, setImportedVideoId] = useState("");

  const detectedPlatform = useMemo(() => detectPlatform(importUrl.trim()), [importUrl]);

  const { data: orgs } = useQuery({
    queryKey: ["organizations"],
    queryFn: () => api.get<{ id: string; name: string }[]>("/api/v1/organizations"),
  });

  const createOrg = useMutation({
    mutationFn: () => api.post("/api/v1/organizations", { name: "My Organization" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["organizations"] }),
  });

  const { data: workspaces } = useQuery({
    queryKey: ["workspaces", orgs?.[0]?.id],
    queryFn: () =>
      api.get<{ id: string; name: string }[]>(`/api/v1/organizations/${orgs![0].id}/workspaces`),
    enabled: !!orgs?.[0]?.id,
  });

  const activeWorkspace = workspaces?.[0]?.id || "";

  const { data: projects } = useQuery({
    queryKey: ["projects", activeWorkspace],
    queryFn: () => api.get<Project[]>(`/api/v1/projects?workspace_id=${activeWorkspace}`),
    enabled: !!activeWorkspace,
  });

  useEffect(() => {
    if (!projectId && projects?.[0]?.id) {
      setProjectId(projects[0].id);
    }
  }, [projects, projectId]);

  const pollVideo = async (videoId: string, attempt = 0): Promise<Video> => {
    if (attempt > 180) {
      throw new Error("Import timed out. Check workers are running and yt-dlp is installed.");
    }
    const video = await api.get<Video>(`/api/v1/videos/${videoId}`);
    const downloadJob = video.jobs?.find((j) => j.type === "DOWNLOAD");

    if (downloadJob?.status === "FAILED" || video.status === "FAILED") {
      throw new Error(
        downloadJob?.error ||
          "Import job failed. Ensure workers are running, the URL is public, and yt-dlp is installed for YouTube/TikTok."
      );
    }

    if (downloadJob?.status === "COMPLETED" || video.status === "READY") {
      return video;
    }

    const pct = downloadJob?.progress ?? Math.min(90, 8 + attempt);
    setStatus(
      `Downloading ${platformLabel(detectedPlatform || "video")}… ${pct}% ` +
        `(${video.title || videoId.slice(0, 8)})`
    );
    await new Promise((r) => setTimeout(r, 700));
    return pollVideo(videoId, attempt + 1);
  };

  const uploadFile = useCallback(async (file: File) => {
    if (!projectId) {
      setError("Select a project first");
      return;
    }
    setError("");
    setImportedVideoId("");
    setStatus("Initializing upload...");
    try {
      const init = await api.post<{
        upload_id: string;
        video_id: string;
        chunk_size: number;
        total_chunks: number;
      }>(`/api/v1/projects/${projectId}/uploads/init`, {
        file_name: file.name,
        file_size: file.size,
        mime_type: file.type || "video/mp4",
      });

      const totalChunks = init.total_chunks;
      for (let i = 0; i < totalChunks; i++) {
        const start = i * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, file.size);
        const chunk = file.slice(start, end);
        await api.uploadChunk(init.upload_id, i, chunk);
        setProgress(Math.round(((i + 1) / totalChunks) * 100));
        setStatus(`Uploading chunk ${i + 1}/${totalChunks}`);
      }

      setImportedVideoId(init.video_id);
      setStatus(`Upload complete! Video ID: ${init.video_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
      setStatus("");
    }
  }, [projectId]);

  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      if (acceptedFiles[0]) uploadFile(acceptedFiles[0]);
    },
    [uploadFile]
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { "video/*": [".mp4", ".webm", ".mov"] },
    maxFiles: 1,
    disabled: !projectId,
  });

  const importMutation = useMutation({
    mutationFn: async () => {
      const result = await api.post<ImportResponse>(`/api/v1/projects/${projectId}/import`, {
        url: importUrl.trim(),
        title: importTitle.trim() || undefined,
      });
      setImportedVideoId(result.video_id);
      setStatus(
        `Queued ${platformLabel(result.platform)} import “${result.title}”. Downloading…`
      );
      return pollVideo(result.video_id);
    },
    onSuccess: (video) => {
      setError("");
      setImportedVideoId(video.id);
      setStatus(
        `Import ready! “${video.title}” downloaded. Continue to translation with emotional voice preview.`
      );
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Import failed");
      setStatus("");
    },
  });

  const handleImport = () => {
    setError("");
    if (!projectId) {
      setError("Select a project first");
      return;
    }
    if (!importUrl.trim()) {
      setError("Enter a video URL");
      return;
    }
    try {
      new URL(importUrl.trim());
    } catch {
      setError("Enter a valid URL (include https://)");
      return;
    }
    importMutation.mutate();
  };

  return (
    <DashboardLayout>
      <h1 className="text-3xl font-bold text-white">Upload & Import</h1>
      <p className="mt-2 text-[#888888]">
        Upload videos or import from URL — YouTube short links, TikTok, and direct MP4/WebM
      </p>

      {!orgs?.length ? (
        <div className="mt-8 rounded-lg border border-[#2a2a2a] bg-[#141414] p-6 text-center">
          <p className="text-[#888888]">Create an organization before uploading or importing.</p>
          <Button className="mt-4" onClick={() => createOrg.mutate()} disabled={createOrg.isPending}>
            {createOrg.isPending ? "Creating…" : "Create Organization"}
          </Button>
        </div>
      ) : (
        <>
          <div className="mt-6 max-w-md space-y-2">
            <label htmlFor="upload-project" className="text-sm text-[#888888]">
              Project
            </label>
            {projects?.length ? (
              <select
                id="upload-project"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#2a2a2a] bg-[#141414] px-3 text-white"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id} className="bg-slate-900">
                    {p.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="rounded-lg border border-[#2a2a2a] bg-[#141414] p-4 text-sm text-[#888888]">
                No projects yet.{" "}
                <Link href="/projects" className="text-[#e0234e] hover:underline">
                  Create a project
                </Link>{" "}
                first.
              </div>
            )}
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <Upload className="h-6 w-6 text-[#e0234e]" />
                <CardTitle>Upload Video</CardTitle>
              </CardHeader>
              <CardContent>
                <div
                  {...getRootProps()}
                  className={cn(
                    "flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-white/20 p-12 transition-colors",
                    isDragActive && "border-[#e0234e] bg-[#e0234e]/10",
                    !projectId && "cursor-not-allowed opacity-50"
                  )}
                >
                  <input {...getInputProps()} />
                  <Upload className="h-10 w-10 text-white/40" />
                  <p className="mt-4 text-[#888888]">Drag & drop video or click to browse</p>
                  <p className="mt-1 text-xs text-white/40">MP4, WebM, MOV — chunked upload with resume</p>
                </div>
                {progress > 0 && (
                  <div className="mt-4">
                    <div className="h-2 rounded-full bg-white/10">
                      <div
                        className="h-2 rounded-full bg-[#e0234e] transition-all"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                    <p className="mt-2 text-sm text-[#888888]">{progress}%</p>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <LinkIcon className="h-6 w-6 text-[#e0234e]" />
                <CardTitle>Import from URL</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <Input
                  placeholder="https://youtu.be/RytEksWMrm4?si=…"
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleImport()}
                />
                <Input
                  placeholder="Title (optional)"
                  value={importTitle}
                  onChange={(e) => setImportTitle(e.target.value)}
                />

                {detectedPlatform && (
                  <div className="flex items-center gap-2 text-xs text-[#888888]">
                    <LinkIcon
                      className={cn(
                        "h-3.5 w-3.5",
                        detectedPlatform === "youtube" ? "text-red-400" : "text-[#e0234e]"
                      )}
                    />
                    Detected: <span className="text-[#ededed]">{platformLabel(detectedPlatform)}</span>
                    {detectedPlatform !== "direct" && detectedPlatform !== "unknown" && (
                      <span className="text-white/40">· uses yt-dlp</span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {EXAMPLE_URLS.map((ex) => (
                    <button
                      key={ex.label}
                      type="button"
                      onClick={() => setImportUrl(ex.url)}
                      className="rounded-md border border-[#2a2a2a] bg-[#0f0f0f] px-2.5 py-1 text-xs text-[#888888] transition-colors hover:border-[#e0234e]/40 hover:text-white"
                    >
                      Try {ex.label}
                    </button>
                  ))}
                </div>

                <Button
                  onClick={handleImport}
                  disabled={!projectId || !importUrl.trim() || importMutation.isPending}
                  className="w-full"
                >
                  {importMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Importing…
                    </>
                  ) : (
                    "Import"
                  )}
                </Button>
                <p className="text-xs text-white/40">
                  Direct MP4/WebM links work immediately. YouTube, TikTok, and others require{" "}
                  <code className="text-[#ff3366]">yt-dlp</code> on the worker machine.
                  Share links like <code className="text-white/50">youtu.be/…?si=…</code> are
                  normalized automatically.
                </p>
              </CardContent>
            </Card>
          </div>

          {error && (
            <Card className="mt-6 border-red-500/30">
              <CardContent className="flex items-start gap-3 pt-6">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
                <p className="text-sm text-red-300">{error}</p>
              </CardContent>
            </Card>
          )}

          {status && !error && (
            <Card className="mt-6">
              <CardContent className="flex flex-col gap-3 pt-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  {importMutation.isPending ? (
                    <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-[#e0234e]" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                  )}
                  <p className="text-sm text-[#ededed]">{status}</p>
                </div>
                <div className="flex flex-wrap gap-3">
                  {projectId && (
                    <Link
                      href={`/projects/${projectId}`}
                      className="text-sm text-[#e0234e] hover:underline"
                    >
                      View project →
                    </Link>
                  )}
                  {importedVideoId && projectId && (
                    <Link
                      href={`/review?project=${projectId}&video=${importedVideoId}`}
                      className="text-sm text-[#e0234e] hover:underline"
                    >
                      Review AI results →
                    </Link>
                  )}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </DashboardLayout>
  );
}
