"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { VideoIcon } from "lucide-react";
import Link from "next/link";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type Project, type Video } from "@/lib/api";
import { VideoPlayer } from "@/components/review/video-player";
import { SubtitleTimeline } from "@/components/review/subtitle-timeline";
import { AIInfoPanel } from "@/components/review/ai-info-panel";
import { ExportPanel } from "@/components/review/export-panel";
import { ProcessingStatus } from "@/components/review/processing-status";

interface TimelineData {
  duration: number;
  speakers?: Array<{ id: string; label: string; ageGroup?: string; voiceStyle?: string; pitch?: string }>;
  tracks: Array<{
    id: string; type: string; label?: string;
    clips: Array<{
      id: string; start: number; end: number;
      speakerLabel?: string; translatedText?: string; originalText?: string; emotion?: string;
    }>;
  }>;
}

export default function ReviewPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const projectId = searchParams.get("project") || "";
  const videoId = searchParams.get("video") || "";
  const [currentTime, setCurrentTime] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);

  const { data: project } = useQuery({
    queryKey: ["project", projectId],
    queryFn: () => api.get<Project>(`/api/v1/projects/${projectId}`),
    enabled: !!projectId,
  });

  const { data: video } = useQuery({
    queryKey: ["video", videoId],
    queryFn: () => api.get<Video>(`/api/v1/videos/${videoId}`),
    enabled: !!videoId,
  });

  const { data: translations } = useQuery({
    queryKey: ["translations", videoId],
    queryFn: () => api.get<Array<{ id: string; targetLang: string; status: string }>>(`/api/v1/translations?video_id=${videoId}`),
    enabled: !!videoId,
  });

  const { data: timeline } = useQuery({
    queryKey: ["timeline", projectId],
    queryFn: () => api.get<{ data: TimelineData }>(`/api/v1/projects/${projectId}/timelines/latest`),
    enabled: !!projectId,
  });

  const { data: faceTracks } = useQuery({
    queryKey: ["face-tracks", videoId],
    queryFn: () => api.get<Array<{ trackId: string; faceId: string; dominantGender?: string; dominantAgeGroup?: string; dominantEmotion?: string }>>(`/api/v1/videos/${videoId}/face-analysis/tracks`),
    enabled: !!videoId,
  });

  const translationId = translations?.[0]?.id;
  const dialogueClips = useMemo(() => timeline?.data?.tracks?.find((t) => t.type === "subtitle")?.clips || [], [timeline]);
  const activeClip = useMemo(() => dialogueClips.find((c) => currentTime >= c.start && currentTime <= c.end), [dialogueClips, currentTime]);

  const speakerTracks = useMemo(() => {
    if (!faceTracks?.length) return [];
    return faceTracks.map((ft, i) => ({ ...ft, speakerLabel: timeline?.data?.speakers?.[i]?.label || `Speaker ${i + 1}` }));
  }, [faceTracks, timeline]);

  const processingSteps = useMemo(() => [
    { label: "Upload", done: !!video?.assets?.length },
    { label: "Audio Extracted", done: (video?.status ?? "") !== "UPLOADING" },
    { label: "Speech Recognized", done: !!translationId },
    { label: "Speakers Detected", done: (timeline?.data?.speakers?.length ?? 0) > 0 },
    { label: "Faces Detected", done: (faceTracks?.length ?? 0) > 0 },
    { label: "Translation Complete", done: (translations ?? []).some((t) => t.status === "COMPLETED") },
    { label: "Voice Generated", done: dialogueClips.some((c) => c.translatedText) },
    { label: "Preview Ready", done: !!timeline },
  ], [video, translationId, timeline, faceTracks, translations, dialogueClips]);

  const startTranslation = useMutation({
    mutationFn: (targetLang: string) => api.post(`/api/v1/videos/${videoId}/translate`, { target_lang: targetLang }),
  });

  const handleExport = useCallback(() => {
    api.post(`/api/v1/videos/${videoId}/export`, { format: "mp4", resolution: "1080p" });
  }, [videoId]);

  const handleSeek = useCallback((time: number) => {
    if (videoRef.current) { videoRef.current.currentTime = time; setCurrentTime(time); }
  }, []);

  const videoSrc = video?.assets?.find((a) => a.type === "ORIGINAL" || a.type === "PROXY")?.download_url;

  if (!projectId) {
    return (
      <DashboardLayout>
        <div className="flex min-h-[60vh] items-center justify-center">
          <Card className="w-full max-w-md">
            <CardContent className="pt-6 text-center">
              <VideoIcon className="mx-auto h-12 w-12 text-[#e0234e]" />
              <h2 className="mt-4 text-xl font-semibold text-white">No Project Selected</h2>
              <p className="mt-2 text-sm text-[#888888]">Upload a video first to see the review page.</p>
              <Link href="/upload"><Button className="mt-6">Go to Upload</Button></Link>
            </CardContent>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white">{video?.title || "Review"}</h1>
          <p className="mt-1 text-sm text-[#888888]">Review AI analysis, edit subtitles, and export</p>
        </div>
        <Link href={`/upload?project=${projectId}`}><Button variant="outline" size="sm"><VideoIcon className="mr-1 h-4 w-4" /> Upload</Button></Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4">
          <VideoPlayer ref={videoRef} src={videoSrc} onTimeUpdate={setCurrentTime} />
          <SubtitleTimeline
            clips={dialogueClips}
            activeClipId={activeClip?.id}
            onSeek={handleSeek}
          />
          <ExportPanel
            videoId={videoId}
            translationId={translationId}
            onExportVideo={handleExport}
            onExportSubtitles={() => translationId && window.open(`/api/v1/translations/${translationId}/subtitles/srt`, "_blank")}
          />
        </div>

        <div className="space-y-4">
          <ProcessingStatus steps={processingSteps} />
          <AIInfoPanel
            speakers={timeline?.data?.speakers}
            faceTracks={speakerTracks}
            activeSegment={activeClip ? {
              speakerLabel: activeClip.speakerLabel,
              emotion: activeClip.emotion,
              originalText: activeClip.originalText,
              translatedText: activeClip.translatedText,
            } : null}
            onTranslate={(lang) => startTranslation.mutate(lang)}
          />
        </div>
      </div>
    </DashboardLayout>
  );
}
