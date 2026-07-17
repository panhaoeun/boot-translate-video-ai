"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Mic, Sparkles, Play } from "lucide-react";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type Voice } from "@/lib/api";

export default function VoicesPage() {
  const queryClient = useQueryClient();
  const [designPrompt, setDesignPrompt] = useState("");
  const [previewText, setPreviewText] = useState("Hello, this is a voice preview.");

  const { data: voices } = useQuery({
    queryKey: ["voices"],
    queryFn: () => api.get<Voice[]>("/api/v1/voices"),
  });

  const designVoice = useMutation({
    mutationFn: () => api.post("/api/v1/voices/design", { prompt: designPrompt }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["voices"] });
      setDesignPrompt("");
    },
  });

  const previewTTS = useMutation({
    mutationFn: (voiceId: string) =>
      api.post<{ download_url: string }>(`/api/v1/voices/${voiceId}/preview`, {
        text: previewText,
        lang: "en",
      }),
  });

  return (
    <DashboardLayout>
      <h1 className="text-3xl font-bold text-white">Voice Library</h1>
      <p className="mt-2 text-[#888888]">Clone, design, and preview voices powered by VoxCPM</p>

      <Card className="mt-8">
        <CardHeader>
          <Sparkles className="h-6 w-6 text-[#e0234e]" />
          <CardTitle>Voice Design</CardTitle>
        </CardHeader>
        <CardContent className="flex gap-4">
          <Input
            placeholder='e.g. "Cinematic male narrator" or "British female"'
            value={designPrompt}
            onChange={(e) => setDesignPrompt(e.target.value)}
            className="flex-1"
          />
          <Button onClick={() => designVoice.mutate()} disabled={!designPrompt}>
            Design Voice
          </Button>
        </CardContent>
      </Card>

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {voices?.map((voice) => (
          <Card key={voice.id}>
            <CardHeader>
              <Mic className="h-6 w-6 text-[#e0234e]" />
              <CardTitle className="text-lg">{voice.name}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-[#888888]">{voice.description || voice.type}</p>
              {voice.prompt && (
                <p className="mt-2 text-xs text-[#ff3366]/60">&ldquo;{voice.prompt}&rdquo;</p>
              )}
              <Button
                variant="secondary"
                size="sm"
                className="mt-4"
                onClick={() => previewTTS.mutate(voice.id)}
              >
                <Play className="h-3 w-3" /> Preview
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </DashboardLayout>
  );
}
