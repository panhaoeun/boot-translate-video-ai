import "./lib/env.js";
import { Redis } from "ioredis";
import { startEnqueueServer } from "./enqueue-server.js";
import { createWorkers } from "./workers/index.js";

const connection = new Redis(process.env.REDIS_URL || "redis://localhost:6379", {
  maxRetriesPerRequest: null,
});

console.log("Starting VoxStudio workers...");
console.log(
  `Cloudinary: ${process.env.CLOUDINARY_URL || process.env.CLOUDINARY_CLOUD_NAME ? "configured" : "MISSING credentials"}`
);

const workers = createWorkers(connection);
const enqueuePort = parseInt(process.env.WORKER_ENQUEUE_PORT || "8101", 10);
startEnqueueServer(connection, enqueuePort);

process.on("SIGTERM", async () => {
  console.log("Shutting down workers...");
  await Promise.all(workers.map((w) => w.close()));
  await connection.quit();
  process.exit(0);
});

console.log(`Workers running: ${workers.length} queues active`);
