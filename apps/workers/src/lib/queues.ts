import { Queue } from "bullmq";
import type { Redis } from "ioredis";
import type { JobPayload } from "./db.js";

const queues = new Map<string, Queue>();

export function getQueue(connection: Redis, name: string): Queue {
  if (!queues.has(name)) {
    queues.set(name, new Queue(name, {
      connection: connection as never,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: 200,
        removeOnFail: 100,
      },
    }));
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
    backoff: { type: "exponential", delay: 2000 },
    removeOnComplete: 200,
    removeOnFail: 100,
  });
  return job.id ?? payload.jobId;
}
