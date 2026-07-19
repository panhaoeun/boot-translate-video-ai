import { Worker, type Job } from "bullmq";
import type { Redis } from "ioredis";
import { prisma, updateJob, publishEvent, type JobPayload } from "../lib/db.js";
import "../lib/env.js";
import { enqueueNextDubbingStep } from "../lib/pipeline.js";
import { addJob } from "../lib/queues.js";
import { handleMetadata } from "./handlers/ingestion.js";
import { handleThumbnail } from "./handlers/ingestion.js";
import { handleProxy } from "./handlers/ingestion.js";
import { handleSpeechExtract } from "./handlers/ingestion.js";
import { handleDownload } from "./handlers/ingestion.js";
import { handleSpeech } from "./handlers/analysis.js";
import { handleSpeakerAnalysis } from "./handlers/analysis.js";
import { handleFaceAnalysis } from "./handlers/analysis.js";
import { handleTranslation } from "./handlers/translation.js";
import { handleVoice, handleVoiceSegment, handleSubtitle } from "./handlers/translation.js";
import { handleAudioMix, handleLipSync, handleRender, handleExport } from "./handlers/rendering.js";
import { handleNotification, handleCleanup } from "./handlers/system.js";

const WORKER_CONCURRENCY = parseInt(process.env.WORKER_CONCURRENCY || "3");

const STALL_INTERVAL = parseInt(process.env.WORKER_STALL_INTERVAL || "30000");

export function createWorkers(connection: Redis): Worker[] {
  const heavyQueues = new Set(["voice-segment", "audio-mix", "lip-sync", "render"]);
  const lightQueues = new Set(["notification", "cleanup"]);

  const queues = [
    { name: "metadata", handler: handleMetadata },
    { name: "thumbnail", handler: handleThumbnail },
    { name: "proxy", handler: handleProxy },
    { name: "speech-extract", handler: handleSpeechExtract },
    { name: "download", handler: handleDownload },
    { name: "speech", handler: handleSpeech },
    { name: "speaker-analysis", handler: handleSpeakerAnalysis },
    { name: "face-analysis", handler: handleFaceAnalysis },
    { name: "translation", handler: handleTranslation },
    { name: "voice", handler: handleVoice },
    { name: "voice-segment", handler: handleVoiceSegment },
    { name: "subtitle", handler: handleSubtitle },
    { name: "audio-mix", handler: handleAudioMix },
    { name: "lip-sync", handler: handleLipSync },
    { name: "render", handler: handleRender },
    { name: "export", handler: handleExport },
    { name: "notification", handler: handleNotification },
    { name: "cleanup", handler: handleCleanup },
  ];

  return queues.map(({ name, handler }) => {
    let concurrency = WORKER_CONCURRENCY;
    if (heavyQueues.has(name)) {
      concurrency = Math.max(1, Math.min(concurrency, 2));
    } else if (lightQueues.has(name)) {
      concurrency = Math.max(concurrency, 5);
    }

    const worker = new Worker(name, async (job: Job<JobPayload>) => handler(job, connection), {
      connection: connection as never,
      concurrency,
      stalledInterval: STALL_INTERVAL,
      lockDuration: heavyQueues.has(name) ? 60000 : 30000,
      maxStalledCount: heavyQueues.has(name) ? 5 : 3,
    });

    worker.on("failed", (job, err) => {
      console.error(`Job ${job?.id} in ${name} failed:`, err.message);
    });

    worker.on("completed", async (job) => {
      if (job && heavyQueues.has(name)) {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    });

    return worker;
  });
}

export async function chainNext(job: Job<JobPayload>, redis: Redis, currentStep: string) {
  const { projectId, videoId, userId, input } = job.data;
  if (input.skipChain) return;
  await enqueueNextDubbingStep(redis, { projectId, videoId, userId, currentStep, input });
}

export async function refreshDubbingTimeline(projectId: string, videoId: string, translationId: string) {
  const [translation, video, speakers, segments] = await Promise.all([
    prisma.translation.findUnique({ where: { id: translationId } }),
    prisma.video.findUnique({ where: { id: videoId } }),
    prisma.speaker.findMany({ where: { videoId, projectId } }),
    prisma.dialogueSegment.findMany({
      where: { translationId },
      orderBy: { startMs: "asc" },
    }),
  ]);

  const duration = video?.duration || Math.max(8, ...segments.map((s) => s.endMs / 1000), 1);

  const dialogueClips = segments.map((seg) => {
    const sp = speakers.find((s) => s.id === seg.speakerId);
    return {
      id: `dlg-${seg.id}`,
      start: seg.startMs / 1000,
      end: seg.endMs / 1000,
      kind: "dialogue",
      segmentId: seg.id,
      speakerId: seg.speakerId,
      speakerLabel: sp?.label,
      originalText: seg.originalText,
      translatedText: seg.translatedText,
      emotion: seg.emotion,
      emotionIntensity: seg.emotionIntensity,
      voiceStyle: sp?.style,
      playbackSpeed: seg.playbackSpeed,
      pitch: seg.pitch,
      pauseMs: seg.pauseMs,
      audioKey: seg.audioKey,
      label: (seg.translatedText || seg.originalText || "").slice(0, 48),
    };
  });

  const data = {
    duration,
    playhead: 0,
    translationId,
    videoId,
    sourceLang: translation?.sourceLang,
    targetLang: translation?.targetLang,
    speakers: speakers.map((s) => ({
      id: s.id,
      label: s.label,
      ageGroup: s.ageGroup,
      voiceStyle: s.style,
      energy: s.energy,
      pitch: s.pitch,
      speakingRate: s.speakingRate,
      voicePrompt: s.voicePrompt,
      preserveIdentity: s.preserveIdentity,
    })),
    tracks: [
      { id: "video-1", type: "video", label: "Video", clips: [{ id: "v1", start: 0, end: duration, kind: "media", label: "Main Video" }] },
      { id: "dialogue-1", type: "dialogue", label: "Dialogue", clips: dialogueClips },
      { id: "bgm-1", type: "bgm", label: "BGM", clips: [{ id: "bgm1", start: 0, end: duration, kind: "bgm", label: "Background" }] },
      { id: "subtitle-1", type: "subtitle", label: "Subtitles", clips: dialogueClips.map((c) => ({
        id: `sub-${c.segmentId}`, start: c.start, end: c.end, kind: "subtitle",
        segmentId: c.segmentId, label: c.label, translatedText: c.translatedText, originalText: c.originalText,
      })) },
    ],
    exportDefaults: {
      container: "mp4", resolution: "1080p", videoCodec: "h264",
      preserveBgm: true, preserveAmbient: true, replaceDialogueOnly: true,
      normalizeLoudness: true, removeClipping: true, multiLanguageTracks: false, lipSync: false,
    },
  };

  const latest = await prisma.timeline.findFirst({ where: { projectId }, orderBy: { version: "desc" } });
  await prisma.timeline.create({
    data: { projectId, version: (latest?.version || 0) + 1, data: data as never },
  });
}

export async function enqueueProcessingJobs(
  connection: Redis, projectId: string, videoId: string | undefined, storageKey: string
) {
  if (!videoId) return;
  const jobTypes = ["METADATA", "THUMBNAIL", "PROXY", "SPEECH_EXTRACT"] as const;
  const queueMap: Record<string, string> = {
    METADATA: "metadata", THUMBNAIL: "thumbnail", PROXY: "proxy", SPEECH_EXTRACT: "speech-extract",
  };
  for (const jobType of jobTypes) {
    const dbJob = await prisma.job.create({
      data: { projectId, videoId, type: jobType, status: "QUEUED", input: { storageKey } },
    });
    await addJob(connection, queueMap[jobType], {
      jobId: dbJob.id, projectId, videoId, type: jobType, input: { storageKey },
    });
  }
}

export function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${s.toFixed(3).padStart(6, "0").replace(".", ",")}`;
}
