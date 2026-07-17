"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Scissors, Trash2, Save, Undo2, Redo2 } from "lucide-react";
import Link from "next/link";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type Project } from "@/lib/api";
import { formatDuration } from "@/lib/utils";
import { create } from "zustand";

interface TimelineClip {
  id: string;
  start: number;
  end: number;
  assetId?: string;
  label?: string;
}

interface TimelineTrack {
  id: string;
  type: "video" | "audio" | "subtitle";
  clips: TimelineClip[];
}

interface TimelineData {
  duration: number;
  tracks: TimelineTrack[];
  playhead: number;
}

interface TimelineStore {
  data: TimelineData;
  history: TimelineData[];
  historyIndex: number;
  setData: (data: TimelineData) => void;
  undo: () => void;
  redo: () => void;
  splitClip: (trackId: string, clipId: string, time: number) => void;
  deleteClip: (trackId: string, clipId: string) => void;
}

const DEFAULT_LOCAL_TIMELINE: TimelineData = {
  duration: 60,
  tracks: [
    { id: "video-1", type: "video", clips: [{ id: "v1", start: 0, end: 60, label: "Main Video" }] },
    { id: "audio-1", type: "audio", clips: [{ id: "a1", start: 0, end: 60, label: "Audio Track" }] },
    { id: "subtitle-1", type: "subtitle", clips: [] },
  ],
  playhead: 0,
};

const useTimelineStore = create<TimelineStore>((set, get) => ({
  data: DEFAULT_LOCAL_TIMELINE,
  history: [],
  historyIndex: -1,
  setData: (data) => {
    const { history, historyIndex, data: current } = get();
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push(current);
    set({ data, history: newHistory, historyIndex: newHistory.length - 1 });
  },
  undo: () => {
    const { history, historyIndex } = get();
    if (historyIndex >= 0) {
      set({ data: history[historyIndex], historyIndex: historyIndex - 1 });
    }
  },
  redo: () => {
    const { history, historyIndex } = get();
    if (historyIndex < history.length - 2) {
      set({ data: history[historyIndex + 2], historyIndex: historyIndex + 1 });
    }
  },
  splitClip: (trackId, clipId, time) => {
    const { data, setData } = get();
    const newData = structuredClone(data);
    const track = newData.tracks.find((t) => t.id === trackId);
    const clip = track?.clips.find((c) => c.id === clipId);
    if (!clip || time <= clip.start || time >= clip.end) return;
    const newClip: TimelineClip = { id: `${clipId}-b`, start: time, end: clip.end, label: clip.label };
    clip.end = time;
    track!.clips.push(newClip);
    setData(newData);
  },
  deleteClip: (trackId, clipId) => {
    const { data, setData } = get();
    const newData = structuredClone(data);
    const track = newData.tracks.find((t) => t.id === trackId);
    if (track) track.clips = track.clips.filter((c) => c.id !== clipId);
    setData(newData);
  },
}));

export default function EditorPage() {
  return (
    <Suspense fallback={<DashboardLayout><p className="text-[#888888]">Loading editor…</p></DashboardLayout>}>
      <EditorPageContent />
    </Suspense>
  );
}

function EditorPageContent() {
  const searchParams = useSearchParams();
  const [projectId, setProjectId] = useState(searchParams.get("project") || "");
  const { data: timelineData, setData, undo, redo, splitClip, deleteClip } = useTimelineStore();
  const timelineRef = useRef(timelineData);
  timelineRef.current = timelineData;

  const { data: orgs } = useQuery({
    queryKey: ["organizations"],
    queryFn: () => api.get<{ id: string; name: string }[]>("/api/v1/organizations"),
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

  const { data: serverTimeline, error: timelineError } = useQuery({
    queryKey: ["timeline", projectId],
    queryFn: () =>
      api.get<{ id: string; data: TimelineData; version: number }>(
        `/api/v1/projects/${projectId}/timeline`
      ),
    enabled: !!projectId && !!projects?.some((p) => p.id === projectId),
  });

  useEffect(() => {
    if (serverTimeline?.data) setData(serverTimeline.data);
  }, [serverTimeline, setData]);

  const saveTimeline = useMutation({
    mutationFn: (data: TimelineData) =>
      api.put<{ id: string; data: TimelineData; version: number }>(
        `/api/v1/projects/${projectId}/timeline`,
        { data }
      ),
  });

  const saveTimelineRef = useRef(saveTimeline.mutate);
  saveTimelineRef.current = saveTimeline.mutate;

  const handleSave = useCallback(() => {
    if (!projectId) return;
    saveTimelineRef.current(timelineRef.current);
  }, [projectId]);

  useEffect(() => {
    if (!projectId || !projects?.some((p) => p.id === projectId)) return;
    const interval = setInterval(() => {
      saveTimelineRef.current(timelineRef.current);
    }, 5000);
    return () => clearInterval(interval);
  }, [projectId, projects]);

  const trackColors = { video: "bg-blue-500/30", audio: "bg-green-500/30", subtitle: "bg-yellow-500/30" };

  return (
    <DashboardLayout>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white">Timeline Editor</h1>
          <p className="text-[#888888]">Video, audio, and subtitle tracks</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={undo}><Undo2 className="h-4 w-4" /></Button>
          <Button variant="secondary" size="sm" onClick={redo}><Redo2 className="h-4 w-4" /></Button>
          <Button size="sm" onClick={handleSave} disabled={!projectId || saveTimeline.isPending}>
            <Save className="h-4 w-4" /> Save
          </Button>
        </div>
      </div>

      <div className="mt-6 max-w-md space-y-2">
        <label htmlFor="editor-project" className="text-sm text-[#888888]">
          Project
        </label>
        {projects?.length ? (
          <select
            id="editor-project"
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="h-10 w-full rounded-md border border-[#2a2a2a] bg-[#141414] px-3 text-white"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id} className="bg-[#141414]">
                {p.name}
              </option>
            ))}
          </select>
        ) : (
          <div className="rounded-md border border-[#2a2a2a] bg-[#141414] p-4 text-sm text-[#888888]">
            No projects yet.{" "}
            <Link href="/projects" className="link-accent">
              Create a project
            </Link>{" "}
            first.
          </div>
        )}
      </div>

      {timelineError && (
        <p className="mt-4 text-sm text-red-400">
          {timelineError instanceof Error ? timelineError.message : "Failed to load timeline"}
        </p>
      )}

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Preview</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex aspect-video items-center justify-center rounded-lg bg-black/50">
            <p className="text-[#666666]">Video preview — {formatDuration(timelineData.playhead)}</p>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader><CardTitle>Timeline</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {timelineData.tracks.map((track) => (
            <div key={track.id} className="flex items-center gap-2">
              <span className="w-20 text-xs uppercase text-[#888888]">{track.type}</span>
              <div className={`relative h-12 flex-1 rounded ${trackColors[track.type]}`}>
                {track.clips.map((clip) => (
                  <div
                    key={clip.id}
                    className="absolute top-1 flex h-10 items-center rounded bg-white/20 px-2 text-xs text-white"
                    style={{
                      left: `${(clip.start / timelineData.duration) * 100}%`,
                      width: `${((clip.end - clip.start) / timelineData.duration) * 100}%`,
                    }}
                  >
                    <span className="truncate">{clip.label || clip.id}</span>
                    <button
                      className="ml-auto"
                      onClick={() => splitClip(track.id, clip.id, (clip.start + clip.end) / 2)}
                    >
                      <Scissors className="h-3 w-3" />
                    </button>
                    <button onClick={() => deleteClip(track.id, clip.id)}>
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </DashboardLayout>
  );
}
