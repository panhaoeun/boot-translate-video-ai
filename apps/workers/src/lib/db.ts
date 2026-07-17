import { PrismaClient, Prisma } from "@prisma/client";
import type { Redis } from "ioredis";

export const prisma = new PrismaClient();

export async function updateJob(
  jobId: string,
  data: {
    status?: string;
    progress?: number;
    output?: Record<string, unknown>;
    error?: string;
  }
) {
  await prisma.job.update({
    where: { id: jobId },
    data: {
      ...(data.status && { status: data.status as never }),
      ...(data.progress !== undefined && { progress: data.progress }),
      ...(data.output && { output: data.output as Prisma.InputJsonValue }),
      ...(data.error && { error: data.error }),
      ...(data.status === "PROCESSING" && { startedAt: new Date() }),
      ...(data.status === "COMPLETED" && { completedAt: new Date() }),
    },
  });
}

export async function publishEvent(redis: Redis, projectId: string, event: Record<string, unknown>) {
  await redis.publish(`project:${projectId}:events`, JSON.stringify(event));
}

export interface JobPayload {
  jobId: string;
  projectId: string;
  videoId?: string;
  userId?: string;
  type: string;
  input: Record<string, unknown>;
}
