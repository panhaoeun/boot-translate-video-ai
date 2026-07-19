"use client";

import { forwardRef, useEffect, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";

interface VideoPlayerProps {
  src?: string;
  poster?: string;
  onTimeUpdate?: (time: number) => void;
}

export const VideoPlayer = forwardRef<HTMLVideoElement, VideoPlayerProps>(
  function VideoPlayer({ src, poster, onTimeUpdate }, ref) {
    const handleTimeUpdate = useCallback(() => {
      if (typeof ref === "object" && ref?.current && onTimeUpdate) {
        onTimeUpdate(ref.current.currentTime);
      }
    }, [ref, onTimeUpdate]);

    useEffect(() => {
      const el = typeof ref === "object" ? ref?.current : null;
      if (!el || !onTimeUpdate) return;
      el.addEventListener("timeupdate", handleTimeUpdate);
      return () => el.removeEventListener("timeupdate", handleTimeUpdate);
    }, [ref, onTimeUpdate, handleTimeUpdate]);

    return (
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <video
            ref={ref}
            className="w-full aspect-video bg-black"
            controls
            src={src}
            poster={poster}
          >
            <track kind="captions" />
          </video>
        </CardContent>
      </Card>
    );
  }
);
