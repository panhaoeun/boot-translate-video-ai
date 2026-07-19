"use client";

import { useMemo } from "react";
import { Languages } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface SubtitleClip {
  id: string;
  start: number;
  end: number;
  speakerLabel?: string;
  translatedText?: string;
  originalText?: string;
}

interface SubtitleTimelineProps {
  clips: SubtitleClip[];
  activeClipId?: string;
  currentTime?: number;
  onSeek?: (time: number) => void;
  translationId?: string;
  onStartTranslation?: () => void;
}

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toFixed(1).padStart(4, "0")}`;
}

export function SubtitleTimeline({ clips, activeClipId, onSeek }: SubtitleTimelineProps) {
  const activeClip = useMemo(() => {
    return clips.find((c) => c.id === activeClipId);
  }, [clips, activeClipId]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm font-medium">
          <Languages className="h-4 w-4 text-[#e0234e]" /> Subtitles
        </CardTitle>
      </CardHeader>
      <CardContent className="max-h-80 overflow-y-auto p-0">
        {clips.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#888888]">
            No subtitles available. AI processing in progress...
          </div>
        ) : (
          <div className="divide-y divide-[#2a2a2a]">
            {clips.map((clip) => (
              <button
                key={clip.id}
                onClick={() => onSeek?.(clip.start)}
                className={cn(
                  "w-full text-left px-4 py-3 text-sm transition-colors hover:bg-white/5",
                  activeClip?.id === clip.id && "bg-[#e0234e]/10"
                )}
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#666666] font-mono">
                    {formatTime(clip.start)} &rarr; {formatTime(clip.end)}
                  </span>
                  {clip.speakerLabel && (
                    <span className="text-xs text-[#e0234e]">{clip.speakerLabel}</span>
                  )}
                </div>
                <p className="mt-0.5 text-white/80 truncate">
                  {clip.translatedText || clip.originalText}
                </p>
              </button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
