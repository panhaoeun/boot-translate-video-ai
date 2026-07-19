"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Save, Send, Undo2, Redo2, Download } from "lucide-react";
import Link from "next/link";
import { create } from "zustand";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type Project } from "@/lib/api";
import {
  EMOTION_OPTIONS,
  VOICE_STYLE_PRESETS,
  type DubbingTimelineData,
  type TimelineClipBase,
} from "@/lib/dubbing";
import { formatDuration } from "@/lib/utils";

type TimelineData = DubbingTimelineData;

interface TimelineStore {
  data: TimelineData;
  history: TimelineData[];
  historyIndex: number;
  setData: (data: TimelineData) => void;
  undo: () => void;
  redo: () => void;
  updateClip: (trackId: string, clipId: string, patch: Partial<TimelineClipBase>) => void;
  updateSpeaker: (speakerId: string, patch: Record<string, unknown>) => void;
}

const DEFAULT_LOCAL_TIMELINE: TimelineData = {
  duration: 60,
  playhead: 0,
  tracks: [
    { id: "video-1", type: "video", label: "Video", clips: [{ id: "v1", start: 0, end: 60, kind: "media", label: "Main Video" }] },
    { id: "dialogue-1", type: "dialogue", label: "Dialogue", clips: [] },
    { id: "bgm-1", type: "bgm", label: "BGM", clips: [{ id: "bgm1", start: 0, end: 60, kind: "bgm", label: "Background" }] },
    { id: "subtitle-1", type: "subtitle", label: "Subtitles", clips: [] },
  ],
  speakers: [],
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
  updateClip: (trackId, clipId, patch) => {
    const { data, setData } = get();
    const next = structuredClone(data);
    const track = next.tracks.find((t) => t.id === trackId);
    const clip = track?.clips.find((c) => c.id === clipId);
    if (!clip) return;
    Object.assign(clip, patch);
    setData(next);
  },
  updateSpeaker: (speakerId, patch) => {
    const { data, setData } = get();
    const next = structuredClone(data);
    const sp = next.speakers?.find((s) => s.id === speakerId);
    if (!sp) return;
    Object.assign(sp, patch);
    setData(next);
  },
}));

const TRACK_COLORS: Record<string, string> = {
  video: "bg-blue-500/30",
  audio: "bg-green-500/30",
  dialogue: "bg-violet-500/30",
  bgm: "bg-emerald-500/25",
  subtitle: "bg-amber-500/30",
};

export default function EditorPage() {
  return (
    <Suspense
      fallback={
        <DashboardLayout>
          <p className="text-[#888888]">Loading dubbing studio…</p>
        </DashboardLayout>
      }
    >
      <EditorPageContent />
    </Suspense>
  );
}

function EditorPageContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const [projectId, setProjectId] = useState(searchParams.get("project") || "");
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [assistantMsg, setAssistantMsg] = useState("");
  const [assistantLog, setAssistantLog] = useState<string[]>([]);
  const { data: timelineData, setData, undo, redo, updateClip, updateSpeaker } = useTimelineStore();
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
    if (!projectId && projects?.[0]?.id) setProjectId(projects[0].id);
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
    if (serverTimeline?.data) setData(serverTimeline.data as TimelineData);
  }, [serverTimeline, setData]);

  const selectedClip = useMemo(() => {
    for (const track of timelineData.tracks) {
      const clip = track.clips.find((c) => c.id === selectedClipId);
      if (clip) return { trackId: track.id, clip };
    }
    return null;
  }, [timelineData, selectedClipId]);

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
    const interval = setInterval(() => saveTimelineRef.current(timelineRef.current), 5000);
    return () => clearInterval(interval);
  }, [projectId, projects]);

  const patchSegment = useMutation({
    mutationFn: async () => {
      if (!selectedClip?.clip.segmentId) return;
      const c = selectedClip.clip;
      return api.patch(`/api/v1/dialogue-segments/${c.segmentId}`, {
        original_text: c.originalText,
        translated_text: c.translatedText,
        emotion: c.emotion,
        emotion_intensity: c.emotionIntensity ?? 50,
        playback_speed: c.playbackSpeed ?? 1,
        pitch: c.pitch ?? 0,
        pause_ms: c.pauseMs ?? 0,
      });
    },
  });

  const patchSpeaker = useMutation({
    mutationFn: async (speakerId: string) => {
      const sp = timelineData.speakers?.find((s) => s.id === speakerId);
      if (!sp) return;
      return api.patch(`/api/v1/speakers/${speakerId}`, {
        label: sp.label,
        age_group: sp.ageGroup,
        style: sp.voiceStyle,
        energy: sp.energy,
        pitch: sp.pitch,
        speaking_rate: sp.speakingRate,
        voice_prompt: sp.voicePrompt,
        preserve_identity: sp.preserveIdentity,
      });
    },
  });

  const regenerate = useMutation({
    mutationFn: async () => {
      const translationId = timelineData.translationId;
      if (!translationId || !selectedClip?.clip.segmentId) throw new Error("No segment selected");
      await patchSegment.mutateAsync();
      return api.post(`/api/v1/translations/${translationId}/regenerate`, {
        segment_ids: [selectedClip.clip.segmentId],
      });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["timeline", projectId] }),
  });

  const exportVideo = useMutation({
    mutationFn: () =>
      api.post<{ export_id: string; downloads?: Record<string, string>; job_id?: string }>(
        "/api/v1/exports",
        {
          project_id: projectId,
          video_id: timelineData.videoId,
          translation_id: timelineData.translationId,
          formats: ["mp4", "srt"],
          options: {
            preserve_bgm: true,
            normalize_loudness: true,
            lip_sync: false,
            resolution: "1080p",
            video_codec: "h264",
            container: "mp4",
          },
        }
      ),
  });

  const assistant = useMutation({
    mutationFn: (message: string) =>
      api.post<{ reply: string; job_id?: string }>("/api/v1/assistant/chat", {
        project_id: projectId,
        video_id: timelineData.videoId,
        translation_id: timelineData.translationId,
        segment_id: selectedClip?.clip.segmentId,
        message,
      }),
    onSuccess: (res) => {
      setAssistantLog((prev) => [...prev, `You: ${assistantMsg}`, `Bot: ${res.reply}`]);
      setAssistantMsg("");
      queryClient.invalidateQueries({ queryKey: ["timeline", projectId] });
    },
  });

  return (
    <DashboardLayout>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-white">AI Dubbing Studio</h1>
          <p className="text-[#888888]">
            Speaker-aware VoxCPM timeline — edit emotion, style, and regenerate per sentence
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={undo}>
            <Undo2 className="h-4 w-4" />
          </Button>
          <Button variant="secondary" size="sm" onClick={redo}>
            <Redo2 className="h-4 w-4" />
          </Button>
          <Button size="sm" onClick={handleSave} disabled={!projectId || saveTimeline.isPending}>
            <Save className="h-4 w-4" /> Save
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!timelineData.videoId || exportVideo.isPending}
            onClick={() => exportVideo.mutate()}
          >
            <Download className="h-4 w-4" /> Export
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

      {exportVideo.isSuccess && (
        <p className="mt-3 text-sm text-emerald-300">
          Export queued{exportVideo.data.job_id ? ` (job ${exportVideo.data.job_id})` : ""}.
          {exportVideo.data.downloads?.srt ? " SRT ready." : ""}
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Preview</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex aspect-video flex-col items-center justify-center gap-3 rounded-lg bg-black/50 p-4">
                <p className="text-[#666666]">
                  {timelineData.targetLang
                    ? `${timelineData.sourceLang || "src"} → ${timelineData.targetLang}`
                    : "Run a translation to populate dialogue clips"}{" "}
                  · {formatDuration(timelineData.playhead)}
                </p>
                {selectedClip?.clip.audioKey && (
                  <p className="text-xs text-emerald-400/80">
                    Dubbed audio ready · {selectedClip.clip.audioKey.split("/").pop()}
                  </p>
                )}
                {selectedClip?.clip.translatedText && (
                  <p className="max-w-lg text-center text-sm text-white/80">
                    {selectedClip.clip.translatedText}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Timeline</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {timelineData.tracks.map((track) => (
                <div key={track.id} className="flex items-center gap-2">
                  <span className="w-24 shrink-0 text-xs uppercase text-[#888888]">
                    {track.label || track.type}
                  </span>
                  <div
                    className={`relative h-12 flex-1 overflow-hidden rounded ${TRACK_COLORS[track.type] || "bg-white/10"}`}
                  >
                    {track.clips.map((clip) => (
                      <button
                        key={clip.id}
                        type="button"
                        className={`absolute top-1 flex h-10 items-center truncate rounded px-2 text-left text-xs text-white ${
                          selectedClipId === clip.id ? "bg-white/40 ring-1 ring-white" : "bg-white/20"
                        }`}
                        style={{
                          left: `${(clip.start / Math.max(timelineData.duration, 1)) * 100}%`,
                          width: `${Math.max(((clip.end - clip.start) / Math.max(timelineData.duration, 1)) * 100, 2)}%`,
                        }}
                        onClick={() => setSelectedClipId(clip.id)}
                      >
                        <span className="truncate">{clip.label || clip.speakerLabel || clip.id}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Speakers</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {(timelineData.speakers || []).length === 0 && (
                <p className="text-xs text-[#888888]">
                  Speakers appear after SPEAKER_ANALYSIS in the dubbing pipeline.
                </p>
              )}
              {(timelineData.speakers || []).map((sp) => (
                <div key={sp.id} className="space-y-2 rounded border border-[#2a2a2a] p-3">
                  <input
                    className="w-full rounded border border-[#2a2a2a] bg-[#0f0f0f] px-2 py-1 text-sm text-white"
                    value={sp.label}
                    onChange={(e) => updateSpeaker(sp.id, { label: e.target.value })}
                  />
                  <select
                    className="w-full rounded border border-[#2a2a2a] bg-[#0f0f0f] px-2 py-1 text-sm text-white"
                    value={sp.voiceStyle || "Young Adult"}
                    onChange={(e) => updateSpeaker(sp.id, { voiceStyle: e.target.value })}
                  >
                    {Object.keys(VOICE_STYLE_PRESETS).map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <label className="block text-xs text-[#888888]">
                    Energy {(sp.energy ?? 0.65).toFixed(2)}
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={sp.energy ?? 0.65}
                      className="w-full"
                      onChange={(e) => updateSpeaker(sp.id, { energy: Number(e.target.value) })}
                    />
                  </label>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="w-full"
                    disabled={patchSpeaker.isPending}
                    onClick={() => patchSpeaker.mutate(sp.id)}
                  >
                    Save speaker
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Segment inspector</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {!selectedClip || selectedClip.clip.kind !== "dialogue" ? (
                <p className="text-xs text-[#888888]">Select a dialogue clip on the timeline.</p>
              ) : (
                <>
                  <label className="block text-xs text-[#888888]">
                    Original
                    <textarea
                      className="mt-1 w-full rounded border border-[#2a2a2a] bg-[#0f0f0f] p-2 text-sm text-white"
                      rows={2}
                      value={selectedClip.clip.originalText || ""}
                      onChange={(e) =>
                        updateClip(selectedClip.trackId, selectedClip.clip.id, {
                          originalText: e.target.value,
                        })
                      }
                    />
                  </label>
                  <label className="block text-xs text-[#888888]">
                    Translated
                    <textarea
                      className="mt-1 w-full rounded border border-[#2a2a2a] bg-[#0f0f0f] p-2 text-sm text-white"
                      rows={2}
                      value={selectedClip.clip.translatedText || ""}
                      onChange={(e) =>
                        updateClip(selectedClip.trackId, selectedClip.clip.id, {
                          translatedText: e.target.value,
                          label: e.target.value.slice(0, 48),
                        })
                      }
                    />
                  </label>
                  <label className="block text-xs text-[#888888]">
                    Emotion
                    <select
                      className="mt-1 w-full rounded border border-[#2a2a2a] bg-[#0f0f0f] px-2 py-1 text-sm text-white"
                      value={selectedClip.clip.emotion || "Neutral"}
                      onChange={(e) =>
                        updateClip(selectedClip.trackId, selectedClip.clip.id, {
                          emotion: e.target.value,
                        })
                      }
                    >
                      {EMOTION_OPTIONS.map((e) => (
                        <option key={e} value={e}>
                          {e}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-xs text-[#888888]">
                    Intensity {selectedClip.clip.emotionIntensity ?? 50}%
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={selectedClip.clip.emotionIntensity ?? 50}
                      className="w-full"
                      onChange={(e) =>
                        updateClip(selectedClip.trackId, selectedClip.clip.id, {
                          emotionIntensity: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  <label className="block text-xs text-[#888888]">
                    Speed {selectedClip.clip.playbackSpeed ?? 1}
                    <input
                      type="range"
                      min={0.5}
                      max={2}
                      step={0.05}
                      value={selectedClip.clip.playbackSpeed ?? 1}
                      className="w-full"
                      onChange={(e) =>
                        updateClip(selectedClip.trackId, selectedClip.clip.id, {
                          playbackSpeed: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  <Button
                    className="w-full"
                    size="sm"
                    disabled={regenerate.isPending || !timelineData.translationId}
                    onClick={() => regenerate.mutate()}
                  >
                    <RefreshCw className="h-4 w-4" />
                    {regenerate.isPending ? "Regenerating…" : "Regenerate voice"}
                  </Button>
                  {regenerate.isError && (
                    <p className="text-xs text-red-400">
                      {regenerate.error instanceof Error
                        ? regenerate.error.message
                        : "Regenerate failed"}
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>AI Assistant</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="max-h-40 space-y-1 overflow-y-auto text-xs text-[#aaaaaa]">
                {assistantLog.length === 0 && (
                  <p>Try: “Make Speaker 1 sound calmer” or “Increase excitement to 90%”.</p>
                )}
                {assistantLog.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  className="h-9 flex-1 rounded border border-[#2a2a2a] bg-[#0f0f0f] px-2 text-sm text-white"
                  value={assistantMsg}
                  placeholder="Natural language command…"
                  onChange={(e) => setAssistantMsg(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && assistantMsg.trim()) assistant.mutate(assistantMsg);
                  }}
                />
                <Button
                  size="sm"
                  disabled={!assistantMsg.trim() || !projectId || assistant.isPending}
                  onClick={() => assistant.mutate(assistantMsg)}
                >
                  <Send className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
}
