"use client";

import { StepForward, Download } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

interface ExportPanelProps {
  videoId?: string;
  translationId?: string;
  onExportVideo?: () => void;
  onExportSubtitles?: () => void;
}

export function ExportPanel({ videoId, translationId, onExportVideo, onExportSubtitles }: ExportPanelProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm font-medium">
          <StepForward className="h-4 w-4 text-[#e0234e]" /> Export
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between rounded-lg border border-[#2a2a2a] p-4">
          <div>
            <p className="font-medium text-white text-sm">MP4 Video</p>
            <p className="text-xs text-[#888888]">1080p &middot; H.264 &middot; AAC</p>
          </div>
          <Button size="sm" onClick={onExportVideo} disabled={!videoId}>
            <Download className="h-3.5 w-3.5 mr-1" /> Export
          </Button>
        </div>
        <div className="flex items-center justify-between rounded-lg border border-[#2a2a2a] p-4">
          <div>
            <p className="font-medium text-white text-sm">SRT Subtitles</p>
            <p className="text-xs text-[#888888]">Subtitle file only</p>
          </div>
          <Button variant="outline" size="sm" onClick={onExportSubtitles} disabled={!translationId}>
            <Download className="h-3.5 w-3.5 mr-1" /> Download
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
