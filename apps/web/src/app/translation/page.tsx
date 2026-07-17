"use client";

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Languages, Loader2 } from "lucide-react";
import { DashboardLayout } from "@/components/layout/dashboard-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api, type Translation } from "@/lib/api";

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

export default function TranslationPage() {
  const [projectId, setProjectId] = useState("");
  const [videoId, setVideoId] = useState("");
  const [sourceLang, setSourceLang] = useState("auto");
  const [targetLang, setTargetLang] = useState("es");
  const [translation, setTranslation] = useState<Translation | null>(null);

  const startTranslation = useMutation({
    mutationFn: () =>
      api.post<Translation>(`/api/v1/projects/${projectId}/translations`, {
        video_id: videoId,
        source_lang: sourceLang,
        target_lang: targetLang,
      }),
    onSuccess: setTranslation,
  });

  return (
    <DashboardLayout>
      <h1 className="text-3xl font-bold text-white">AI Translation</h1>
      <p className="mt-2 text-[#888888]">
        Speech recognition → Translation → Voice transfer → Subtitles → Render
      </p>

      <Card className="mt-8 max-w-2xl">
        <CardHeader>
          <Languages className="h-6 w-6 text-[#e0234e]" />
          <CardTitle>Translation Wizard</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Input placeholder="Project ID" value={projectId} onChange={(e) => setProjectId(e.target.value)} />
          <Input placeholder="Video ID" value={videoId} onChange={(e) => setVideoId(e.target.value)} />
          <div className="grid grid-cols-2 gap-4">
            <select
              value={sourceLang}
              onChange={(e) => setSourceLang(e.target.value)}
              className="h-10 rounded-lg border border-[#2a2a2a] bg-[#141414] px-3 text-white"
            >
              <option value="auto">Auto-detect</option>
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>{l.name}</option>
              ))}
            </select>
            <select
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className="h-10 rounded-lg border border-[#2a2a2a] bg-[#141414] px-3 text-white"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>{l.name}</option>
              ))}
            </select>
          </div>
          <Button
            onClick={() => startTranslation.mutate()}
            disabled={!projectId || !videoId || startTranslation.isPending}
          >
            {startTranslation.isPending ? (
              <><Loader2 className="h-4 w-4 animate-spin" /> Processing...</>
            ) : (
              "Start Translation"
            )}
          </Button>
        </CardContent>
      </Card>

      {translation && (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Pipeline Progress</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-[#888888]">Status: {translation.status}</p>
            <div className="mt-4 space-y-2">
              {translation.jobs?.map((job) => (
                <div key={job.id} className="flex items-center gap-4">
                  <span className="w-32 text-sm text-[#ededed]">{job.type}</span>
                  <div className="flex-1 h-2 rounded-full bg-white/10">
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
