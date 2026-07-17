import { Queue } from "bullmq";
import type { Redis } from "ioredis";
import type { JobPayload } from "./db.js";

const queues = new Map<string, Queue>();

export function getQueue(connection: Redis, name: string): Queue {
  if (!queues.has(name)) {
    queues.set(name, new Queue(name, { connection: connection as never }));
  }
  return queues.get(name)!;
}

export async function addJob(
  connection: Redis,
  queueName: string,
  payload: JobPayload
): Promise<string> {
  const queue = getQueue(connection, queueName);
  const job = await queue.add(queueName, payload, {
    jobId: payload.jobId,
    attempts: 3,
    backoff: { type: "exponential", delay: 1000 },
    removeOnComplete: 100,
    removeOnFail: 50,
  });
  return job.id ?? payload.jobId;
}
