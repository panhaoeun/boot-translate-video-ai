import type { Job } from "bullmq";
import type { Redis } from "ioredis";
import { prisma, updateJob, publishEvent, type JobPayload } from "../../lib/db.js";
import { VOICE_STYLE_PRESETS } from "../../lib/dubbing.js";
import { chainNext } from "../index.js";
import { cacheGet, cacheSet, referenceCacheKey } from "../../lib/cache.js";

const BATCH_SIZE = 20;

export async function handleSpeech(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, input } = job.data;
  const translationId = input.translationId as string;
  await updateJob(jobId, { status: "PROCESSING", progress: 15 });

  const defaultEmotion = (input.emotion as string) || "Neutral";
  const transcript = {
    text: "Hello, welcome to VoxStudio AI. This is a demonstration transcript with two speakers.",
    language: (input.sourceLang as string) || "en",
    segments: [
      { start: 0, end: 2.8, text: "Hello, welcome to VoxStudio AI.", speaker: "speaker_0", emotion: defaultEmotion },
      { start: 2.8, end: 5.6, text: "This is a demonstration transcript with two speakers.", speaker: "speaker_1", emotion: defaultEmotion },
      { start: 5.6, end: 8.2, text: "Let's create natural emotional dubbing together.", speaker: "speaker_0", emotion: "Excited" },
    ],
  };

  await prisma.translation.update({
    where: { id: translationId },
    data: { transcript: transcript as never },
  });

  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: transcript });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "SPEECH" });
  await chainNext(job, redis, "SPEECH");
}

export async function handleSpeakerAnalysis(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  const translationId = input.translationId as string;
  await updateJob(jobId, { status: "PROCESSING", progress: 25 });

  if (!videoId) throw new Error("videoId required for SPEAKER_ANALYSIS");

  const translation = await prisma.translation.findUnique({ where: { id: translationId } });
  const transcript = translation?.transcript as {
    language?: string;
    segments?: Array<{ start: number; end: number; text: string; speaker?: string; emotion?: string }>;
  } | null;

  const segments = transcript?.segments || [];
  const speakerKeys = [...new Set(segments.map((s) => s.speaker || "speaker_0"))];
  const existingSpeakers = await prisma.speaker.findMany({ where: { videoId, projectId } });

  if (existingSpeakers.length > 0 && input.resume === true) {
    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { speakers: existingSpeakers.length, segments: segments.length } });
    await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "SPEAKER_ANALYSIS" });
    await chainNext(job, redis, "SPEAKER_ANALYSIS");
    return;
  }

  await prisma.dialogueSegment.deleteMany({ where: { translationId } });
  await prisma.speaker.deleteMany({ where: { videoId, projectId } });

  const styleCycle = Object.keys(VOICE_STYLE_PRESETS);
  const speakerIdByKey = new Map<string, string>();

  for (let i = 0; i < speakerKeys.length; i++) {
    const key = speakerKeys[i];
    const style = styleCycle[i % styleCycle.length];
    const preset = VOICE_STYLE_PRESETS[style as keyof typeof VOICE_STYLE_PRESETS];
    const created = await prisma.speaker.create({
      data: {
        projectId, videoId, label: `Speaker ${i + 1}`,
        ageGroup: preset.ageGroup, style, energy: preset.energy, pitch: preset.pitch,
        speakingRate: preset.speakingRate,
        language: transcript?.language || (input.sourceLang as string) || "en",
        confidence: 0.72, voiceId: (input.voiceId as string) || null,
        voicePrompt: `A ${preset.ageGroup.toLowerCase()} human speaker, ${style}, ${preset.traits.join(", ")}`,
        preserveIdentity: true,
        metadata: { diarizationKey: key, traits: preset.traits, speakingStyle: style },
      },
    });
    speakerIdByKey.set(key, created.id);
  }

  const defaultEmotion = (input.emotion as string) || "Neutral";
  for (let i = 0; i < segments.length; i += BATCH_SIZE) {
    const chunk = segments.slice(i, i + BATCH_SIZE);
    await prisma.$transaction(
      chunk.map((seg) => {
        const speakerId = speakerIdByKey.get(seg.speaker || "speaker_0");
        if (!speakerId) return null;
        return prisma.dialogueSegment.create({
          data: {
            videoId, translationId, speakerId,
            startMs: Math.round(seg.start * 1000), endMs: Math.round(seg.end * 1000),
            originalText: seg.text, emotion: seg.emotion || defaultEmotion, emotionIntensity: 50, confidence: 0.7,
          },
        });
      }).filter(Boolean) as ReturnType<typeof prisma.dialogueSegment.create>[]
    );
  }

  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { speakers: speakerKeys.length, segments: segments.length } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "SPEAKER_ANALYSIS" });
  await chainNext(job, redis, "SPEAKER_ANALYSIS");
}

export async function handleFaceAnalysis(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  await updateJob(jobId, { status: "PROCESSING", progress: 30 });
  await publishEvent(redis, projectId, { type: "job_progress", jobId, progress: 30, jobType: "FACE_ANALYSIS" });

  if (!videoId) {
    throw new Error("videoId required for FACE_ANALYSIS");
  }

  const faceAnalysisEnabled = process.env.FACE_ANALYSIS_ENABLED !== "false";

  if (!faceAnalysisEnabled) {
    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { skipped: true } });
    await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "FACE_ANALYSIS" });
    await chainNext(job, redis, "FACE_ANALYSIS");
    return;
  }

  if (input.resume === true) {
    const existing = await prisma.faceTrack.findFirst({ where: { videoId } });
    if (existing) {
      await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { skipped: true, reason: "already_analyzed" } });
      await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "FACE_ANALYSIS" });
      await chainNext(job, redis, "FACE_ANALYSIS");
      return;
    }
  }

  const asset = await prisma.asset.findFirst({
    where: { videoId, type: "ORIGINAL" },
    orderBy: { createdAt: "desc" },
  });

  if (!asset?.key) {
    console.warn("No video asset found for face analysis, skipping");
    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { skipped: true } });
    await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "FACE_ANALYSIS" });
    await chainNext(job, redis, "FACE_ANALYSIS");
    return;
  }

  const faceApiUrl = process.env.FACE_ANALYSIS_URL || "http://localhost:8000";
  const videoPath = asset.key;

  try {
    const res = await fetch(`${faceApiUrl}/api/v1/videos/${videoId}/face-analysis`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ videoPath, projectId, frameSampleRate: 0.5 }),
    });

    if (!res.ok) {
      throw new Error(`Face analysis API error: ${res.status}`);
    }

    const result = (await res.json()) as {
      data?: { totalFaces: number; totalTracks: number; tracks: Array<{
        trackId: string; faceId: string; dominantGender?: string;
        dominantAgeGroup?: string; dominantEmotion?: string;
        appearanceStart?: number; appearanceEnd?: number;
      }> };
    };

    const faceData = result.data || result as never as { totalFaces: number; totalTracks: number; tracks: Array<Record<string, unknown>> };

    if (faceData.totalTracks > 0) {
      for (let i = 0; i < faceData.tracks.length; i += BATCH_SIZE) {
        const batch = faceData.tracks.slice(i, i + BATCH_SIZE);
        await prisma.$transaction(
          batch.map((track) =>
            prisma.faceTrack.create({
              data: {
                videoId, projectId,
                trackId: track.trackId as string, faceId: track.faceId as string,
                dominantGender: (track.dominantGender as string) || null,
                dominantAgeGroup: (track.dominantAgeGroup as string) || null,
                dominantEmotion: (track.dominantEmotion as string) || null,
                appearanceStart: (track.appearanceStart as number) ?? null,
                appearanceEnd: (track.appearanceEnd as number) ?? null,
                confidence: 0.8,
              },
            })
          )
        );
      }
    }

    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { totalFaces: faceData.totalFaces, totalTracks: faceData.totalTracks } });
    await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "FACE_ANALYSIS", metadata: faceData });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Face analysis failed";
    console.warn("Face analysis error:", message);
    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { skipped: true, error: message } });
    await publishEvent(redis, projectId, { type: "job_progress", jobId, progress: 100, jobType: "FACE_ANALYSIS" });
  }

  await chainNext(job, redis, "FACE_ANALYSIS");
}
