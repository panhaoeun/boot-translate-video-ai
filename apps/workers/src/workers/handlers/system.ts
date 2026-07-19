import type { Job } from "bullmq";
import type { Redis } from "ioredis";
import { updateJob, publishEvent, type JobPayload } from "../../lib/db.js";

export async function handleNotification(job: Job<JobPayload>, redis: Redis) {
  await updateJob(job.data.jobId, { status: "COMPLETED", progress: 100 });
  await publishEvent(redis, job.data.projectId, { type: "notification", message: "Job completed" });
}

export async function handleCleanup(job: Job<JobPayload>, redis: Redis) {
  await updateJob(job.data.jobId, { status: "COMPLETED", progress: 100 });
}
