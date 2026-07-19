"use client";

import { useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Mic, Sparkles, Play, Loader2 } from "lucide-react";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type Voice } from "@/lib/api";
import { cn } from "@/lib/utils";

const EMOTIONAL_PERSONAS = ["girl", "boy", "children"];

export default function VoicesPage() {
  const queryClient = useQueryClient();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [designPrompt, setDesignPrompt] = useState("");
  const [previewText, setPreviewText] = useState(
    "Hello, this is a warm emotional voice preview."
  );
  const [playingId, setPlayingId] = useState<string | null>(null);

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
        emotion: "expressive",
      }),
    onSuccess: (result, voiceId) => {
      setPlayingId(voiceId);
      if (audioRef.current) {
        audioRef.current.src = result.download_url;
        void audioRef.current.play().catch(() => undefined);
      }
    },
  });

  return (
    <DashboardLayout>
      <h1 className="text-3xl font-bold text-white">Voice Library</h1>
      <p className="mt-2 text-[#888888]">
        Clone, design, and preview emotional human voices powered by VoxCPM
      </p>

      <Card className="mt-8">
        <CardHeader>
          <Sparkles className="h-6 w-6 text-[#e0234e]" />
          <CardTitle>Voice Design</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-4">
            <Input
              placeholder='e.g. "Emotional girl" or "Playful children storyteller"'
              value={designPrompt}
              onChange={(e) => setDesignPrompt(e.target.value)}
              className="flex-1"
            />
            <Button onClick={() => designVoice.mutate()} disabled={!designPrompt}>
              Design Voice
            </Button>
          </div>
          <Input
            placeholder="Preview text"
            value={previewText}
            onChange={(e) => setPreviewText(e.target.value)}
          />
          <audio ref={audioRef} controls className="w-full" />
        </CardContent>
      </Card>

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {voices?.map((voice) => {
          const persona = (voice.metadata?.persona || "").toLowerCase();
          const isEmotional = EMOTIONAL_PERSONAS.includes(persona);
          return (
            <Card
              key={voice.id}
              className={cn(isEmotional && "border-[#e0234e]/30")}
            >
              <CardHeader>
                <Mic className="h-6 w-6 text-[#e0234e]" />
                <CardTitle className="text-lg">{voice.name}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-[#888888]">{voice.description || voice.type}</p>
                {isEmotional && (
                  <p className="mt-2 text-xs uppercase tracking-wide text-[#e0234e]/80">
                    Emotional · {persona}
                  </p>
                )}
                {voice.prompt && (
                  <p className="mt-2 text-xs text-[#ff3366]/60">&ldquo;{voice.prompt}&rdquo;</p>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-4"
                  onClick={() => previewTTS.mutate(voice.id)}
                  disabled={previewTTS.isPending && playingId === voice.id}
                >
                  {previewTTS.isPending && playingId === voice.id ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Play className="h-3 w-3" />
                  )}
                  Preview
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </DashboardLayout>
  );
}
