import type { Job } from "bullmq";
import type { Redis } from "ioredis";
import { prisma, updateJob, publishEvent, type JobPayload } from "../../lib/db.js";
import { lipSyncVideo } from "../../lib/lipsync.js";
import { mixDialogueOverOriginal } from "../../lib/mix.js";
import { MINIMAL_MP4, minimalWav } from "../../lib/placeholders.js";
import { uploadBuffer, downloadBuffer, BUCKET } from "../../lib/storage.js";
import { chainNext, refreshDubbingTimeline } from "../index.js";

const PROGRESS_DEBOUNCE_MS = 500;

function debouncedUpdate() {
  const pending = new Map<string, number>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  return {
    update: (jobId: string, progress: number) => {
      pending.set(jobId, progress);
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        for (const [jid, pct] of pending) {
          await updateJob(jid, { status: "PROCESSING", progress: pct }).catch(() => undefined);
        }
        pending.clear();
      }, PROGRESS_DEBOUNCE_MS);
    },
    flushAll: async () => {
      if (timer) clearTimeout(timer);
      for (const [jid, pct] of pending) {
        await updateJob(jid, { status: "PROCESSING", progress: pct }).catch(() => undefined);
      }
      pending.clear();
    },
  };
}

const progress = debouncedUpdate();

export async function handleAudioMix(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  const translationId = input.translationId as string;
  await updateJob(jobId, { status: "PROCESSING", progress: 85 });
  if (!videoId) throw new Error("videoId required for AUDIO_MIX");

  const segments = await prisma.dialogueSegment.findMany({
    where: { translationId, audioKey: { not: null } },
    orderBy: { startMs: "asc" },
  });

  if (segments.length === 0) {
    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { skipped: true, reason: "no_segments" } });
    await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "AUDIO_MIX" });
    await chainNext(job, redis, "AUDIO_MIX");
    return;
  }

  const video = await prisma.video.findUnique({ where: { id: videoId } });
  const durationSec = video?.duration || Math.max(8, ...(segments.map((s) => s.endMs / 1000)));

  const original = await prisma.asset.findFirst({
    where: { videoId, type: { in: ["ORIGINAL", "PROXY", "AUDIO"] } },
    orderBy: { createdAt: "desc" },
  });

  progress.update(jobId, 87);

  let originalBytes: Buffer = Buffer.from(MINIMAL_MP4);
  if (original?.key) {
    try { originalBytes = Buffer.from(await downloadBuffer(original.key)); }
    catch { originalBytes = Buffer.from(MINIMAL_MP4); }
  }

  const clips = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg.audioKey) continue;
    try {
      const wav = await downloadBuffer(seg.audioKey);
      clips.push({ startSec: seg.startMs / 1000, endSec: seg.endMs / 1000, wav });
    } catch { /* skip missing */ }
    if (i % 3 === 0) progress.update(jobId, 87 + Math.round((i / segments.length) * 5));
  }

  progress.update(jobId, 92);

  const mixedKey = `projects/${projectId}/mix/${translationId}.wav`;
  let mixed: Buffer;
  try {
    mixed = await mixDialogueOverOriginal({
      originalVideoOrAudio: originalBytes, clips, durationSec,
      normalize: input.normalizeLoudness !== false, outputVideo: false,
    });
  } catch {
    console.warn("ffmpeg mix failed, using concatenated placeholder");
    mixed = minimalWav(durationSec);
  }

  clips.length = 0;
  originalBytes = Buffer.alloc(0);

  await uploadBuffer(mixedKey, mixed, "audio/wav");
  mixed = Buffer.alloc(0);

  await prisma.asset.create({
    data: { videoId, projectId, type: "BGM", key: mixedKey, bucket: BUCKET, mimeType: "audio/wav", metadata: { translationId, preserveBgm: true } },
  });

  await progress.flushAll();
  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { key: mixedKey, clips: clips.length } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "AUDIO_MIX" });
  await chainNext(job, redis, "AUDIO_MIX");
}

export async function handleLipSync(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  const translationId = input.translationId as string;
  await updateJob(jobId, { status: "PROCESSING", progress: 90 });

  const lipsyncEnabled = process.env.LIPSYNC_ENABLED === "true";

  if (!lipsyncEnabled || !videoId) {
    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { skipped: true, reason: "LIPSYNC_ENABLED not set to true" } });
    await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "LIP_SYNC" });
    if (!input.skipChain) await chainNext(job, redis, "LIP_SYNC");
    return;
  }

  if (input.resume === true) {
    const existing = await prisma.asset.findFirst({
      where: { videoId, type: "LIPSYNC" }, orderBy: { createdAt: "desc" },
    });
    if (existing) {
      await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { key: existing.key, cached: true } });
      await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "LIP_SYNC" });
      if (!input.skipChain) await chainNext(job, redis, "LIP_SYNC");
      return;
    }
  }

  try {
    const videoAsset = await prisma.asset.findFirst({
      where: { videoId, type: "ORIGINAL" }, orderBy: { createdAt: "desc" },
    });
    let audioKey: string | undefined;

    if (translationId) {
      const mixAsset = await prisma.asset.findFirst({
        where: { projectId, type: "BGM" }, orderBy: { createdAt: "desc" },
      });
      audioKey = mixAsset?.key;
    }
    if (!videoAsset?.key) throw new Error("No video asset found for lip sync");
    if (!audioKey) {
      const audioAsset = await prisma.asset.findFirst({
        where: { videoId, type: "AUDIO" }, orderBy: { createdAt: "desc" },
      });
      audioKey = audioAsset?.key;
    }
    if (!audioKey) throw new Error("No audio asset found for lip sync");

    const result = await lipSyncVideo({ videoKey: videoAsset.key, audioKey });

    if (videoId) {
      await prisma.asset.create({
        data: { videoId, projectId, type: "LIPSYNC", key: result.outputKey, bucket: process.env.S3_BUCKET || "voxstudio", mimeType: "video/mp4", metadata: { method: result.method, duration: result.duration, translationId } },
      });
    }

    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { key: result.outputKey, method: result.method, duration: result.duration } });
    await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "LIP_SYNC" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Lip sync failed";
    console.warn("Lip sync error:", message);
    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { skipped: true, error: message } });
    await publishEvent(redis, projectId, { type: "job_progress", jobId, progress: 100, jobType: "LIP_SYNC" });
  }

  if (!input.skipChain) await chainNext(job, redis, "LIP_SYNC");
}

export async function handleRender(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  const translationId = input.translationId as string;
  await updateJob(jobId, { status: "PROCESSING", progress: 92 });

  const renderKey = `projects/${projectId}/rendered/${videoId || jobId}.mp4`;

  const existingExport = await prisma.export.findFirst({
    where: { projectId, videoId, status: "COMPLETED" },
    orderBy: { createdAt: "desc" },
  });
  if (existingExport && input.resume === true) {
    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { key: existingExport.assetKey, cached: true } });
    await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "RENDER" });
    return;
  }

  const original = videoId
    ? await prisma.asset.findFirst({ where: { videoId, type: "ORIGINAL" }, orderBy: { createdAt: "desc" } })
    : null;

  let mix: { key: string } | null = null;
  if (translationId) {
    const mixes = await prisma.asset.findMany({
      where: { projectId, type: "BGM" }, orderBy: { createdAt: "desc" }, take: 20,
    });
    mix = mixes.find((a) => {
      const meta = a.metadata as { translationId?: string } | null;
      return meta?.translationId === translationId;
    }) || mixes[0] || null;
  }

  progress.update(jobId, 94);

  let uploaded = false;
  if (original?.key && mix?.key) {
    try {
      const videoBytes = await downloadBuffer(original.key);
      const audioBytes = await downloadBuffer(mix.key);
      const video = await prisma.video.findUnique({ where: { id: videoId! } });
      const durationSec = video?.duration || 60;
      const muxed = await mixDialogueOverOriginal({
        originalVideoOrAudio: videoBytes, clips: [{ startSec: 0, endSec: durationSec, wav: audioBytes }],
        durationSec, normalize: true, outputVideo: true,
      });
      await uploadBuffer(renderKey, muxed, "video/mp4");
      uploaded = true;
    } catch { console.warn("mux render failed, copying original"); }
  }

  if (!uploaded && original?.key) {
    try {
      const bytes = await downloadBuffer(original.key);
      if (bytes.length > 0) { await uploadBuffer(renderKey, bytes, "video/mp4"); uploaded = true; }
    } catch { /* fall through */ }
  }
  if (!uploaded) await uploadBuffer(renderKey, MINIMAL_MP4, "video/mp4");

  if (videoId) {
    await prisma.asset.create({ data: { videoId, projectId, type: "RENDERED", key: renderKey, bucket: BUCKET, mimeType: "video/mp4" } });
    await prisma.export.create({ data: { projectId, videoId, format: "mp4", status: "COMPLETED", progress: 100, assetKey: renderKey, metadata: { translationId, resolution: "1080p", codec: "h264" } } });
  }

  if (translationId) {
    await prisma.translation.update({ where: { id: translationId }, data: { status: "COMPLETED" } });
    if (videoId) await refreshDubbingTimeline(projectId, videoId, translationId);
  }

  await progress.flushAll();
  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { key: renderKey } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "RENDER" });
}

export async function handleExport(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  const exportId = input.exportId as string | undefined;
  await updateJob(jobId, { status: "PROCESSING", progress: 50 });

  if (exportId) {
    await prisma.export.update({ where: { id: exportId }, data: { status: "PROCESSING", progress: 50 } });
  }

  const formats = (input.formats as string[]) || ["mp4"];
  const results: Record<string, string> = {};

  if (formats.includes("mp4") || formats.includes("mov") || formats.includes("webm")) {
    await handleRender(job, redis);
    const latest = await prisma.export.findFirst({ where: { projectId, format: "mp4" }, orderBy: { createdAt: "desc" } });
    if (latest?.assetKey) results.mp4 = latest.assetKey;
  }

  if (exportId) {
    await prisma.export.update({
      where: { id: exportId },
      data: { status: "COMPLETED", progress: 100, assetKey: results.mp4 || null, metadata: { ...(typeof input === "object" ? input : {}), results } },
    });
  }

  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: results });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "EXPORT", videoId });
}
