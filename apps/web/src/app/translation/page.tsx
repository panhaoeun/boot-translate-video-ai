"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Languages, Loader2, Play, Sparkles, Volume2 } from "lucide-react";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type Project, type Translation, type Video, type Voice } from "@/lib/api";
import { cn } from "@/lib/utils";

const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "zh", name: "Chinese" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "km", name: "Khmer" },
];

const EMOTIONS = [
  { id: "expressive", label: "Expressive" },
  { id: "warm", label: "Warm" },
  { id: "energetic", label: "Energetic" },
  { id: "calm", label: "Calm" },
  { id: "playful", label: "Playful" },
];

const PERSONA_ORDER = ["girl", "boy", "children"];

function personaOf(voice: Voice): string {
  return (voice.metadata?.persona || "").toLowerCase();
}

export default function TranslationPage() {
  return (
    <Suspense fallback={<DashboardLayout><p className="text-[#888888]">Loading…</p></DashboardLayout>}>
      <TranslationPageContent />
    </Suspense>
  );
}

function TranslationPageContent() {
  const searchParams = useSearchParams();
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [projectId, setProjectId] = useState(searchParams.get("project") || "");
  const [videoId, setVideoId] = useState(searchParams.get("video") || "");
  const [sourceLang, setSourceLang] = useState("auto");
  const [targetLang, setTargetLang] = useState("es");
  const [voiceId, setVoiceId] = useState("emotional-girl");
  const [emotion, setEmotion] = useState("expressive");
  const [previewText, setPreviewText] = useState(
    "Hello! This is a warm, emotional preview of the translated voice."
  );
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewMeta, setPreviewMeta] = useState<{ adapter?: string; message?: string } | null>(null);
  const [translation, setTranslation] = useState<Translation | null>(null);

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

  const { data: videos } = useQuery({
    queryKey: ["videos", projectId],
    queryFn: () => api.get<Video[]>(`/api/v1/projects/${projectId}/videos`),
    enabled: !!projectId,
  });

  const { data: voices } = useQuery({
    queryKey: ["voices"],
    queryFn: () => api.get<Voice[]>("/api/v1/voices"),
  });

  useEffect(() => {
    if (!projectId && projects?.[0]?.id) setProjectId(projects[0].id);
  }, [projects, projectId]);

  useEffect(() => {
    if (!videoId && videos?.[0]?.id) setVideoId(videos[0].id);
  }, [videos, videoId]);

  const emotionalVoices = useMemo(() => {
    const list = voices || [];
    const preferred = list
      .filter((v) => PERSONA_ORDER.includes(personaOf(v)))
      .sort(
        (a, b) => PERSONA_ORDER.indexOf(personaOf(a)) - PERSONA_ORDER.indexOf(personaOf(b))
      );
    const rest = list.filter((v) => !PERSONA_ORDER.includes(personaOf(v)));
    return [...preferred, ...rest];
  }, [voices]);

  useEffect(() => {
    if (!emotionalVoices.length) return;
    if (!emotionalVoices.some((v) => v.id === voiceId)) {
      setVoiceId(emotionalVoices[0].id);
    }
  }, [emotionalVoices, voiceId]);

  const selectedVoice = emotionalVoices.find((v) => v.id === voiceId);

  const previewTTS = useMutation({
    mutationFn: () =>
      api.post<{ download_url: string; adapter?: string; message?: string }>(
        `/api/v1/voices/${voiceId}/preview`,
        {
          text: previewText,
          lang: targetLang,
          emotion,
        }
      ),
    onSuccess: (result) => {
      setPreviewUrl(result.download_url);
      setPreviewMeta({ adapter: result.adapter, message: result.message });
      if (audioRef.current) {
        audioRef.current.src = result.download_url;
        audioRef.current.volume = 1;
        void audioRef.current.play().catch(() => undefined);
      }
    },
  });

  const startTranslation = useMutation({
    mutationFn: () =>
      api.post<Translation>(`/api/v1/projects/${projectId}/translations`, {
        video_id: videoId,
        source_lang: sourceLang,
        target_lang: targetLang,
        voice_id: voiceId,
        emotion,
      }),
    onSuccess: setTranslation,
  });

  const { data: liveTranslation } = useQuery({
    queryKey: ["translation", translation?.id],
    queryFn: () => api.get<Translation>(`/api/v1/translations/${translation!.id}`),
    enabled: !!translation?.id,
    refetchInterval: (query) =>
      query.state.data?.status === "COMPLETED" || query.state.data?.status === "FAILED"
        ? false
        : 2500,
  });

  const display = liveTranslation || translation;

  return (
    <DashboardLayout>
      <h1 className="text-3xl font-bold text-white">AI Translation</h1>
      <p className="mt-2 text-[#888888]">
        Import a video, preview emotional girl / boy / children voices, then run the full pipeline
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <Languages className="h-6 w-6 text-[#e0234e]" />
            <CardTitle>Translation Wizard</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm text-[#888888]">Project</label>
              <select
                value={projectId}
                onChange={(e) => {
                  setProjectId(e.target.value);
                  setVideoId("");
                }}
                className="h-10 w-full rounded-lg border border-[#2a2a2a] bg-[#141414] px-3 text-white"
              >
                <option value="">Select project</option>
                {projects?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-sm text-[#888888]">Video</label>
              <select
                value={videoId}
                onChange={(e) => setVideoId(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#2a2a2a] bg-[#141414] px-3 text-white"
                disabled={!projectId}
              >
                <option value="">Select video</option>
                {videos?.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title} ({v.status})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <select
                value={sourceLang}
                onChange={(e) => setSourceLang(e.target.value)}
                className="h-10 rounded-lg border border-[#2a2a2a] bg-[#141414] px-3 text-white"
              >
                <option value="auto">Auto-detect</option>
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
              <select
                value={targetLang}
                onChange={(e) => setTargetLang(e.target.value)}
                className="h-10 rounded-lg border border-[#2a2a2a] bg-[#141414] px-3 text-white"
              >
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>

            <Button
              onClick={() => startTranslation.mutate()}
              disabled={!projectId || !videoId || !voiceId || startTranslation.isPending}
              className="w-full"
            >
              {startTranslation.isPending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Processing...
                </>
              ) : (
                "Start Translation"
              )}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <Sparkles className="h-6 w-6 text-[#e0234e]" />
            <CardTitle>Emotional Voice Preview</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-[#888888]">
              Choose a dynamic human persona — girl, boy, or children — then preview before translating.
            </p>
            {previewMeta?.adapter === "stub" && (
              <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Demo tone preview — API is still on stub. Set VOXCPM_ADAPTER=remote, download VoxCPM2
                (`bash apps/ai-voxcpm/download_model.sh`), and restart for real bot speech.
              </p>
            )}
            {(previewMeta?.adapter === "pytorch" || previewMeta?.adapter === "remote") && (
              <p className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                Real VoxCPM2 Voice Design preview — girl / boy / children use different emotion prompts.
              </p>
            )}

            <div className="grid gap-2 sm:grid-cols-3">
              {emotionalVoices
                .filter((v) => PERSONA_ORDER.includes(personaOf(v)))
                .map((voice) => (
                  <button
                    key={voice.id}
                    type="button"
                    onClick={() => setVoiceId(voice.id)}
                    className={cn(
                      "rounded-lg border p-3 text-left transition-colors",
                      voiceId === voice.id
                        ? "border-[#e0234e] bg-[#e0234e]/10"
                        : "border-[#2a2a2a] bg-[#0f0f0f] hover:border-[#3a3a3a]"
                    )}
                  >
                    <p className="text-sm font-medium text-white">{voice.name}</p>
                    <p className="mt-1 text-xs text-[#888888] line-clamp-2">
                      {voice.description}
                    </p>
                  </button>
                ))}
            </div>

            {emotionalVoices.some((v) => !PERSONA_ORDER.includes(personaOf(v))) && (
              <select
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
                className="h-10 w-full rounded-lg border border-[#2a2a2a] bg-[#141414] px-3 text-white"
              >
                {emotionalVoices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            )}

            <div className="flex flex-wrap gap-2">
              {EMOTIONS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setEmotion(item.id)}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs transition-colors",
                    emotion === item.id
                      ? "border-[#e0234e] bg-[#e0234e]/15 text-white"
                      : "border-[#2a2a2a] text-[#888888] hover:text-white"
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <Input
              value={previewText}
              onChange={(e) => setPreviewText(e.target.value)}
              placeholder="Preview text"
            />

            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                onClick={() => previewTTS.mutate()}
                disabled={!voiceId || !previewText.trim() || previewTTS.isPending}
              >
                {previewTTS.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                Preview voice
              </Button>
              {selectedVoice && (
                <span className="inline-flex items-center gap-1.5 text-xs text-[#888888]">
                  <Volume2 className="h-3.5 w-3.5" />
                  {selectedVoice.name} · {emotion}
                </span>
              )}
            </div>

            <audio ref={audioRef} controls className="w-full" src={previewUrl || undefined} />
            {previewTTS.isError && (
              <p className="text-sm text-red-300">
                {previewTTS.error instanceof Error
                  ? previewTTS.error.message
                  : "Preview failed"}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {display && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Pipeline Progress</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-[#888888]">
              Status: {display.status}
              {display.voice_id ? ` · Voice: ${display.voice_id}` : ""}
            </p>
            <div className="mt-4 space-y-2">
              {display.jobs?.map((job) => (
                <div key={job.id} className="flex items-center gap-4">
                  <span className="w-32 text-sm text-[#ededed]">{job.type}</span>
                  <div className="h-2 flex-1 rounded-full bg-white/10">
                    <div
                      className="h-2 rounded-full bg-[#e0234e]"
                      style={{ width: `${job.progress}%` }}
                    />
                  </div>
                  <span className="text-xs text-[#888888]">{job.status}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </DashboardLayout>
  );
}
