import type { Redis } from "ioredis";
import { Prisma } from "@prisma/client";
import { prisma } from "./db.js";
import { addJob } from "./queues.js";

export const DUBBING_PIPELINE = [
  "SPEECH",
  "SPEAKER_ANALYSIS",
  "FACE_ANALYSIS",
  "TRANSLATION",
  "VOICE_SEGMENT",
  "SUBTITLE",
  "AUDIO_MIX",
  "LIP_SYNC",
  "RENDER",
] as const;

export type DubbingStep = (typeof DUBBING_PIPELINE)[number];

const QUEUE_MAP: Record<DubbingStep, string> = {
  SPEECH: "speech",
  SPEAKER_ANALYSIS: "speaker-analysis",
  FACE_ANALYSIS: "face-analysis",
  TRANSLATION: "translation",
  VOICE_SEGMENT: "voice-segment",
  SUBTITLE: "subtitle",
  AUDIO_MIX: "audio-mix",
  LIP_SYNC: "lip-sync",
  RENDER: "render",
};

export function nextDubbingStep(current: string): DubbingStep | null {
  const idx = DUBBING_PIPELINE.indexOf(current as DubbingStep);
  if (idx < 0 || idx >= DUBBING_PIPELINE.length - 1) return null;
  return DUBBING_PIPELINE[idx + 1];
}

export async function enqueueDubbingStep(
  connection: Redis,
  opts: {
    projectId: string;
    videoId: string;
    userId?: string;
    step: DubbingStep;
    input: Record<string, unknown>;
  }
): Promise<string> {
  const dbJob = await prisma.job.create({
    data: {
      projectId: opts.projectId,
      videoId: opts.videoId,
      type: opts.step,
      status: "QUEUED",
      input: opts.input as Prisma.InputJsonValue,
    },
  });

  await addJob(connection, QUEUE_MAP[opts.step], {
    jobId: dbJob.id,
    projectId: opts.projectId,
    videoId: opts.videoId,
    userId: opts.userId,
    type: opts.step,
    input: opts.input,
  });

  return dbJob.id;
}

export async function enqueueNextDubbingStep(
  connection: Redis,
  opts: {
    projectId: string;
    videoId?: string;
    userId?: string;
    currentStep: string;
    input: Record<string, unknown>;
  }
): Promise<string | null> {
  const next = nextDubbingStep(opts.currentStep);
  if (!next || !opts.videoId) return null;
  return enqueueDubbingStep(connection, {
    projectId: opts.projectId,
    videoId: opts.videoId,
    userId: opts.userId,
    step: next,
    input: opts.input,
  });
}

export async function startDubbingPipeline(
  connection: Redis,
  opts: {
    projectId: string;
    videoId: string;
    userId?: string;
    input: Record<string, unknown>;
  }
): Promise<string> {
  return enqueueDubbingStep(connection, {
    ...opts,
    step: "SPEECH",
  });
}

export async function getLastCompletedStep(
  projectId: string,
  translationId: string
): Promise<{ step: string | null; input: Record<string, unknown> }> {
  const steps = DUBBING_PIPELINE;
  const jobs = await prisma.job.findMany({
    where: {
      projectId,
      type: { in: steps as unknown as string[] },
      status: "COMPLETED",
    },
    orderBy: { createdAt: "desc" },
    take: steps.length,
  });

  const input = jobs.find((j) => {
    const inp = j.input as Record<string, unknown> | null;
    return inp?.translationId === translationId;
  })?.input as Record<string, unknown> | undefined;

  const completedSet = new Set(jobs.map((j) => j.type));
  let lastStep: string | null = null;
  for (const step of steps) {
    if (completedSet.has(step)) {
      lastStep = step;
    } else {
      break;
    }
  }

  return { step: lastStep, input: input || {} };
}

export async function resumePipeline(
  connection: Redis,
  opts: {
    projectId: string;
    videoId: string;
    userId?: string;
    translationId: string;
  }
): Promise<string | null> {
  const { step, input } = await getLastCompletedStep(opts.projectId, opts.translationId);
  if (!step) {
    return startDubbingPipeline(connection, {
      ...opts,
      input: { translationId: opts.translationId, skipChain: false },
    });
  }

  const next = nextDubbingStep(step);
  if (!next) return null;

  return enqueueNextDubbingStep(connection, {
    projectId: opts.projectId,
    videoId: opts.videoId,
    userId: opts.userId,
    currentStep: step,
    input: { ...input, translationId: opts.translationId, resume: true },
  });
}
