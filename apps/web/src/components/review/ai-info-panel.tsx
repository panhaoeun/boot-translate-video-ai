"use client";

import { Monitor, Mic, Volume2, Languages } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface SpeakerInfo {
  id: string;
  label: string;
  ageGroup?: string;
  voiceStyle?: string;
  pitch?: string;
}

interface FaceTrackInfo {
  trackId: string;
  faceId: string;
  speakerLabel?: string;
  dominantGender?: string;
  dominantAgeGroup?: string;
  dominantEmotion?: string;
}

interface ActiveSegmentInfo {
  speakerLabel?: string;
  emotion?: string;
  originalText?: string;
  translatedText?: string;
}

interface AIInfoPanelProps {
  speakers?: SpeakerInfo[];
  faceTracks?: FaceTrackInfo[];
  activeSegment?: ActiveSegmentInfo | null;
  translationPending?: boolean;
  onTranslate?: (lang: string) => void;
}

const QUICK_LANGS = [
  { code: "km", label: "Khmer" },
  { code: "zh", label: "Chinese" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "th", label: "Thai" },
  { code: "vi", label: "Vietnamese" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
];

export function AIInfoPanel({ speakers, faceTracks, activeSegment, onTranslate }: AIInfoPanelProps) {
  return (
    <div className="space-y-4">
      {faceTracks && faceTracks.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <Monitor className="h-4 w-4 text-[#e0234e]" /> Face Analysis
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {faceTracks.map((track) => (
              <div key={track.trackId} className="rounded-lg border border-[#2a2a2a] p-3 text-sm">
                <div className="flex items-center gap-2 mb-2">
                  <Monitor className="h-3.5 w-3.5 text-[#e0234e]" />
                  <span className="font-medium text-white">{track.speakerLabel || track.trackId}</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {track.dominantGender && (
                    <div><span className="text-[#666666]">Gender:</span> <span className="text-white">{track.dominantGender}</span></div>
                  )}
                  {track.dominantAgeGroup && (
                    <div><span className="text-[#666666]">Age:</span> <span className="text-white">{track.dominantAgeGroup}</span></div>
                  )}
                  {track.dominantEmotion && (
                    <div><span className="text-[#666666]">Emotion:</span> <span className="text-white">{track.dominantEmotion}</span></div>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {speakers && speakers.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <Mic className="h-4 w-4 text-[#e0234e]" /> Voice Profiles
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {speakers.map((sp) => (
              <div key={sp.id} className="flex items-center gap-3 rounded-lg border border-[#2a2a2a] p-3 text-sm">
                <Mic className="h-4 w-4 shrink-0 text-[#e0234e]" />
                <div className="min-w-0">
                  <p className="text-white truncate">{sp.label}</p>
                  <p className="text-xs text-[#666666] truncate">{sp.voiceStyle} &middot; {sp.ageGroup} &middot; {sp.pitch}</p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {activeSegment && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <Volume2 className="h-4 w-4 text-[#e0234e]" /> Current Segment
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {activeSegment.speakerLabel && (
              <div><span className="text-[#666666]">Speaker:</span> <span className="text-white">{activeSegment.speakerLabel}</span></div>
            )}
            {activeSegment.emotion && (
              <div><span className="text-[#666666]">Emotion:</span> <span className="text-white">{activeSegment.emotion}</span></div>
            )}
            {activeSegment.originalText && (
              <div>
                <span className="text-[#666666]">Original:</span>
                <p className="mt-0.5 text-white/70">{activeSegment.originalText}</p>
              </div>
            )}
            {activeSegment.translatedText && (
              <div>
                <span className="text-[#666666]">Translated:</span>
                <p className="mt-0.5 text-white">{activeSegment.translatedText}</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {onTranslate && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm font-medium">
              <Languages className="h-4 w-4 text-[#e0234e]" /> Quick Translate
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {QUICK_LANGS.map((lang) => (
                <button
                  key={lang.code}
                  onClick={() => onTranslate(lang.code)}
                  className="rounded-md border border-[#2a2a2a] bg-[#0f0f0f] px-3 py-1.5 text-xs text-[#888888] transition-colors hover:border-[#e0234e]/40 hover:text-white"
                >
                  {lang.label}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
