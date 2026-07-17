"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Subtitles } from "lucide-react";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { formatDuration } from "@/lib/utils";

interface SubtitleSegment {
  start: number;
  end: number;
  text: string;
}

interface Subtitle {
  id: string;
  video_id: string;
  format: string;
  content: string;
  segments: SubtitleSegment[];
}

export default function SubtitlesPage() {
  const [videoId, setVideoId] = useState("");

  const { data: subtitles } = useQuery({
    queryKey: ["subtitles", videoId],
    queryFn: () => api.get<Subtitle[]>(`/api/v1/videos/${videoId}/subtitles`),
    enabled: !!videoId,
  });

  const exportSubtitle = async (subtitleId: string, format: string) => {
    const result = await api.post<{ download_url: string }>(
      `/api/v1/subtitles/${subtitleId}/export`,
      { format }
    );
    window.open(result.download_url, "_blank");
  };

  return (
    <DashboardLayout>
      <h1 className="text-3xl font-bold text-white">Subtitle Editor</h1>
      <p className="mt-2 text-[#888888]">Edit, style, and export subtitles</p>

      <Input
        placeholder="Video ID"
        value={videoId}
        onChange={(e) => setVideoId(e.target.value)}
        className="mt-6 max-w-md"
      />

      {subtitles?.map((subtitle) => (
        <Card key={subtitle.id} className="mt-6">
          <CardHeader className="flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <Subtitles className="h-5 w-5 text-[#e0234e]" />
              <CardTitle>{subtitle.format} Subtitles</CardTitle>
            </div>
            <div className="flex gap-2">
              {["SRT", "VTT", "ASS"].map((fmt) => (
                <Button key={fmt} variant="secondary" size="sm" onClick={() => exportSubtitle(subtitle.id, fmt)}>
                  Export {fmt}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {(subtitle.segments || []).map((seg, i) => (
                <div key={i} className="flex gap-4 rounded-lg bg-[#141414] p-3">
                  <span className="w-32 shrink-0 text-xs text-[#ff3366]">
                    {formatDuration(seg.start)} → {formatDuration(seg.end)}
                  </span>
                  <span className="text-sm text-[#ededed]">{seg.text}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ))}
    </DashboardLayout>
  );
}
