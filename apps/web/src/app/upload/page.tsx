"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useDropzone } from "react-dropzone";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Upload, Link as LinkIcon, AlertCircle } from "lucide-react";
import Link from "next/link";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type Project, type Video } from "@/lib/api";
import { cn } from "@/lib/utils";

const CHUNK_SIZE = 5 * 1024 * 1024;

interface ImportResponse {
  video_id: string;
  job_id: string;
  status: string;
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

  const pollVideo = async (videoId: string) => {
    const video = await api.get<Video>(`/api/v1/videos/${videoId}`);
    const downloadJob = video.jobs?.find((j) => j.type === "DOWNLOAD");
    if (downloadJob?.status === "FAILED") {
      throw new Error(
        downloadJob.error ||
          "Import job failed. Ensure workers are running and the URL is accessible."
      );
    }
    if (video.status === "READY" || video.status === "PROCESSING") {
      return video;
    }
    if (video.status === "FAILED") {
      throw new Error("Video import failed.");
    }
    await new Promise((r) => setTimeout(r, 2000));
    return pollVideo(videoId);
  };

  const uploadFile = useCallback(async (file: File) => {
    if (!projectId) {
      setError("Select a project first");
      return;
    }
    setError("");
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
      setStatus(`Import queued (${result.video_id.slice(0, 8)}…). Downloading…`);
      return pollVideo(result.video_id);
    },
    onSuccess: (video) => {
      setError("");
      setStatus(
        `Import successful! "${video.title}" is ${video.status}. ` +
          `${video.jobs?.length ?? 0} processing jobs running.`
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
      <p className="mt-2 text-[#888888]">Upload videos or import from URL</p>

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
              placeholder="https://example.com/video.mp4"
              value={importUrl}
              onChange={(e) => setImportUrl(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleImport()}
            />
            <Input
              placeholder="Title (optional)"
              value={importTitle}
              onChange={(e) => setImportTitle(e.target.value)}
            />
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
          <CardContent className="pt-6">
            <p className="text-sm text-[#ededed]">{status}</p>
            {projectId && (
              <Link
                href={`/projects/${projectId}`}
                className="mt-2 inline-block text-sm text-[#e0234e] hover:underline"
              >
                View project videos →
              </Link>
            )}
          </CardContent>
        </Card>
      )}
        </>
      )}
    </DashboardLayout>
  );
}
