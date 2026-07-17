import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Redis } from "ioredis";
import type { JobPayload } from "./lib/db.js";
import { addJob } from "./lib/queues.js";

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function startEnqueueServer(connection: Redis, port = 8101): void {
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "healthy", service: "voxstudio-workers-enqueue" }));
      return;
    }

    const match = req.url?.match(/^\/enqueue\/([a-z-]+)$/);
    if (req.method !== "POST" || !match) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ detail: "Not found" }));
      return;
    }

    try {
      const queueName = match[1];
      const body = JSON.parse(await readBody(req)) as JobPayload;
      const jobId = await addJob(connection, queueName, body);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ job_id: jobId, queue: queueName, status: "queued" }));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Enqueue failed";
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ detail: message }));
    }
  });

  server.listen(port, () => {
    console.log(`Enqueue server listening on http://localhost:${port}`);
  });
}
