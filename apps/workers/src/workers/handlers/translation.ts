import type { Job } from "bullmq";
import type { Redis } from "ioredis";
import { prisma, updateJob, publishEvent, type JobPayload } from "../../lib/db.js";
import { type AgeGroup, type PitchBand } from "../../lib/dubbing.js";
import { minimalWav } from "../../lib/placeholders.js";
import { uploadBuffer, downloadBuffer, BUCKET } from "../../lib/storage.js";
import { synthesizeSegment } from "../../lib/voxcpm.js";
import { chainNext, formatTime, refreshDubbingTimeline } from "../index.js";
import { cacheGet, cacheSet, translationCacheKey, ttsCacheKey } from "../../lib/cache.js";

const CONCURRENCY_LIMIT = 3;
const CHUNK_SIZE = 5;
const PROGRESS_DEBOUNCE_MS = 500;

function debouncedUpdate() {
  const pending = new Map<string, { progress: number; timestamp: number }>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  async function flush(redis: Redis, jobId: string) {
    const entry = pending.get(jobId);
    if (!entry) return;
    pending.delete(jobId);
    await updateJob(jobId, { status: "PROCESSING", progress: entry.progress });
  }

  return {
    update: (redis: Redis, jobId: string, progress: number) => {
      const now = Date.now();
      const existing = pending.get(jobId);
      if (existing && now - existing.timestamp < PROGRESS_DEBOUNCE_MS && progress < 100) {
        existing.progress = Math.max(existing.progress, progress);
        return;
      }
      pending.set(jobId, { progress, timestamp: now });
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        for (const jid of pending.keys()) {
          flush(redis, jid);
        }
      }, PROGRESS_DEBOUNCE_MS);
    },
    flushAll: async (redis: Redis, jobId: string) => {
      if (timer) clearTimeout(timer);
      await flush(redis, jobId);
    },
  };
}

const progressTracker = debouncedUpdate();

export async function handleTranslation(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, input } = job.data;
  const translationId = input.translationId as string;
  const targetLang = (input.targetLang as string) || "en";
  const sourceLang = (input.sourceLang as string) || "auto";
  await updateJob(jobId, { status: "PROCESSING", progress: 40 });

  const segments = await prisma.dialogueSegment.findMany({
    where: { translationId },
    orderBy: { startMs: "asc" },
  });

  if (segments.length === 0) {
    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { segments: [] } });
    await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "TRANSLATION" });
    await chainNext(job, redis, "TRANSLATION");
    return;
  }

  const translatedJson = [];
  const batchSize = Math.min(CHUNK_SIZE, Math.max(1, Math.ceil(segments.length / 4)));

  const existingCache = await cacheGet<Record<string, string>>(redis, `trans:${translationId}`);
  const cacheMap = existingCache || {};

  for (let i = 0; i < segments.length; i += batchSize) {
    const chunk = segments.slice(i, i + batchSize);
    const results = await Promise.allSettled(
      chunk.map(async (seg) => {
        const cacheKey = translationCacheKey(seg.originalText || "", sourceLang, targetLang);
        const cached = cacheMap[seg.id] || (await cacheGet<string>(redis, cacheKey));
        if (cached) {
          return { seg, text: cached };
        }
        const text = `[${targetLang}] ${seg.originalText}`;
        cacheMap[seg.id] = text;
        return { seg, text };
      })
    );

    const updates = [];
    for (const result of results) {
      if (result.status === "fulfilled") {
        const { seg, text } = result.value;
        updates.push(
          prisma.dialogueSegment.update({
            where: { id: seg.id },
            data: { translatedText: text },
          })
        );
        translatedJson.push({
          id: seg.id,
          start: seg.startMs / 1000,
          end: seg.endMs / 1000,
          text,
          speakerId: seg.speakerId,
        });
      }
    }
    await prisma.$transaction(updates);

    await cacheSet(redis, `trans:${translationId}`, cacheMap, 7200);
    const pct = 40 + Math.round(((i + batchSize) / segments.length) * 45);
    progressTracker.update(redis, jobId, pct);
  }

  await prisma.translation.update({
    where: { id: translationId },
    data: { translatedText: translatedJson as never },
  });

  await progressTracker.flushAll(redis, jobId);
  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { segments: translatedJson } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "TRANSLATION" });
  await chainNext(job, redis, "TRANSLATION");
}

export async function handleVoice(job: Job<JobPayload>, redis: Redis) {
  return handleVoiceSegment(job, redis);
}

export async function handleVoiceSegment(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  const translationId = input.translationId as string;
  await updateJob(jobId, { status: "PROCESSING", progress: 50 });

  const segmentIds = (input.segmentIds as string[] | undefined) || undefined;
  const resultOnly = input.resume === true;

  if (resultOnly) {
    const completedJob = await prisma.job.findFirst({
      where: { projectId, type: "VOICE_SEGMENT", status: "COMPLETED" },
      orderBy: { completedAt: "desc" },
    });
    if (completedJob) {
      await updateJob(jobId, { status: "COMPLETED", progress: 100, output: completedJob.output || {} });
      await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "VOICE_SEGMENT" });
      await chainNext(job, redis, "VOICE_SEGMENT");
      return;
    }
  }

  const where = segmentIds?.length ? { id: { in: segmentIds } } : { translationId };
  const allSegments = await prisma.dialogueSegment.findMany({
    where, include: { speaker: true }, orderBy: { startMs: "asc" },
  });

  const segments = allSegments.filter((s) => !s.audioKey);

  if (segments.length === 0) {
    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { synthesized: 0, skipped: true } });
    await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "VOICE_SEGMENT" });
    if (!segmentIds?.length) {
      await chainNext(job, redis, "VOICE_SEGMENT");
    }
    return;
  }

  const sourceLang = (input.sourceLang as string) || "en";
  const targetLang = (input.targetLang as string) || "en";
  let done = 0;

  const processSegment = async (seg: typeof segments[0]): Promise<boolean> => {
    const text = (seg.translatedText || seg.originalText || "").trim();
    if (!text) return false;

    const cacheKey = ttsCacheKey(text, seg.speakerId || "none", seg.emotion || "Neutral", targetLang);
    const cached = await cacheGet<{ key: string; duration: number }>(redis, cacheKey);
    if (cached) {
      await prisma.dialogueSegment.update({
        where: { id: seg.id },
        data: { audioKey: cached.key, endMs: Math.max(seg.endMs, seg.startMs + Math.round(cached.duration * 1000)) },
      });
      return true;
    }

    const sp = seg.speaker;
    if (!sp) return false;

    const ageGroup = (sp.ageGroup || "Adult") as AgeGroup;
    const pitch = (sp.pitch || "Medium") as PitchBand;
    const emotionType = seg.emotion || "Neutral";
    const intensity = Math.min(100, Math.max(0, seg.emotionIntensity ?? 50)) / 100;

    let referenceAudioB64: string | null = null;
    if (sp.preserveIdentity && sp.referenceAudioKey) {
      try {
        const ref = await downloadBuffer(sp.referenceAudioKey);
        referenceAudioB64 = ref.toString("base64");
      } catch { referenceAudioB64 = null; }
    }

    let audio: Buffer;
    let duration: number;
    try {
      const result = await synthesizeSegment({
        translatedText: text, sourceLanguage: sourceLang, targetLanguage: targetLang,
        speakerProfile: {
          ageGroup, style: sp.style || "Young Adult", energy: sp.energy ?? 0.65,
          pitch, speakingRate: sp.speakingRate ?? 1.0, accent: sp.accent || undefined,
          language: sp.language || targetLang, confidence: sp.confidence ?? undefined,
        },
        emotion: { type: emotionType, intensity },
        voicePrompt: sp.voicePrompt, preserveIdentity: sp.preserveIdentity, referenceAudioB64,
      });
      audio = result.audio;
      duration = result.duration;
    } catch (err) {
      console.warn("VoxCPM synthesize failed, using placeholder WAV:", err);
      const slotSec = Math.max(0.8, (seg.endMs - seg.startMs) / 1000);
      audio = minimalWav(slotSec);
      duration = slotSec;
    }

    const audioKey = `projects/${projectId}/dialogue/${seg.id}.wav`;
    await uploadBuffer(audioKey, audio, "audio/wav");

    await cacheSet(redis, cacheKey, { key: audioKey, duration }, 86400);

    const endMs = seg.startMs + Math.round(duration * 1000);
    await prisma.dialogueSegment.update({
      where: { id: seg.id },
      data: { audioKey, endMs: Math.max(seg.endMs, endMs), alignment: [{ start: seg.startMs / 1000, end: endMs / 1000, text }] },
    });

    if (videoId) {
      await prisma.asset.create({
        data: { videoId, projectId, type: "DIALOGUE", key: audioKey, bucket: BUCKET, mimeType: "audio/wav", metadata: { segmentId: seg.id, speakerId: seg.speakerId } },
      });
    }

    return true;
  };

  for (let i = 0; i < segments.length; i += CONCURRENCY_LIMIT) {
    const batch = segments.slice(i, i + CONCURRENCY_LIMIT);
    const results = await Promise.allSettled(batch.map((seg) => processSegment(seg)));

    done += results.filter((r) => r.status === "fulfilled" && r.value).length;
    const pct = 50 + Math.round((done / Math.max(allSegments.length, 1)) * 40);
    progressTracker.update(redis, jobId, pct);
  }

  await progressTracker.flushAll(redis, jobId);
  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { synthesized: done } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "VOICE_SEGMENT" });

  if (!segmentIds?.length) {
    await chainNext(job, redis, "VOICE_SEGMENT");
  }
}

export async function handleSubtitle(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  const translationId = input.translationId as string;
  await updateJob(jobId, { status: "PROCESSING", progress: 80 });

  const segments = await prisma.dialogueSegment.findMany({
    where: { translationId }, include: { speaker: true }, orderBy: { startMs: "asc" },
  });

  const cueSegments = segments.map((seg) => ({
    start: seg.startMs / 1000, end: seg.endMs / 1000,
    text: seg.translatedText || seg.originalText,
    speaker: seg.speaker.label, speakerId: seg.speakerId,
  }));

  const srtContent = cueSegments
    .map((seg, i) => `${i + 1}\n${formatTime(seg.start)} --> ${formatTime(seg.end)}\n${seg.text}\n`)
    .join("\n");

  if (videoId) {
    const existing = await prisma.subtitle.findFirst({
      where: { videoId, translationId },
    });
    if (existing) {
      await prisma.subtitle.update({
        where: { id: existing.id },
        data: { content: srtContent, segments: cueSegments as never },
      });
    } else {
      await prisma.subtitle.create({
        data: { videoId, translationId, format: "SRT", content: srtContent, segments: cueSegments as never },
      });
    }
    await refreshDubbingTimeline(projectId, videoId, translationId);
  }

  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { format: "SRT", count: cueSegments.length } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "SUBTITLE" });
  await chainNext(job, redis, "SUBTITLE");
}
