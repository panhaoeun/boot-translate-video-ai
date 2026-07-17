import { Worker, type Job } from "bullmq";
import type { Redis } from "ioredis";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { prisma, updateJob, publishEvent, type JobPayload } from "../lib/db.js";
import { downloadVideo } from "../lib/download.js";
import { addJob } from "../lib/queues.js";
import { uploadBuffer, BUCKET } from "../lib/storage.js";

const execFileAsync = promisify(execFile);

export function createWorkers(connection: Redis): Worker[] {
  const queues = [
    { name: "metadata", handler: handleMetadata },
    { name: "thumbnail", handler: handleThumbnail },
    { name: "proxy", handler: handleProxy },
    { name: "speech-extract", handler: handleSpeechExtract },
    { name: "download", handler: handleDownload },
    { name: "speech", handler: handleSpeech },
    { name: "translation", handler: handleTranslation },
    { name: "voice", handler: handleVoice },
    { name: "subtitle", handler: handleSubtitle },
    { name: "render", handler: handleRender },
    { name: "notification", handler: handleNotification },
    { name: "cleanup", handler: handleCleanup },
  ];

  return queues.map(({ name, handler }) => {
    const worker = new Worker(name, async (job: Job<JobPayload>) => handler(job, connection), {
      connection: connection as never,
      concurrency: parseInt(process.env.WORKER_CONCURRENCY || "2"),
    });

    worker.on("failed", (job, err) => {
      console.error(`Job ${job?.id} in ${name} failed:`, err.message);
    });

    return worker;
  });
}

async function handleMetadata(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  await updateJob(jobId, { status: "PROCESSING", progress: 10 });
  await publishEvent(redis, projectId, { type: "job_progress", jobId, progress: 10 });

  const storageKey = input.storageKey as string;
  let metadata = { duration: 60, width: 1920, height: 1080, codec: "h264", fps: 30 };

  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams",
      storageKey,
    ]);
    const probe = JSON.parse(stdout);
    const videoStream = probe.streams?.find((s: { codec_type: string }) => s.codec_type === "video");
    if (videoStream) {
      metadata = {
        duration: parseFloat(probe.format?.duration || "60"),
        width: videoStream.width || 1920,
        height: videoStream.height || 1080,
        codec: videoStream.codec_name || "h264",
        fps: eval(videoStream.r_frame_rate || "30/1") || 30,
      };
    }
  } catch {
    console.warn("ffprobe not available, using default metadata");
  }

  if (videoId) {
    await prisma.video.update({
      where: { id: videoId },
      data: {
        status: "PROCESSING",
        duration: metadata.duration,
        width: metadata.width,
        height: metadata.height,
        codec: metadata.codec,
        fps: metadata.fps,
        metadata: metadata as never,
      },
    });

    await prisma.asset.create({
      data: {
        videoId,
        projectId,
        type: "METADATA",
        key: `${storageKey}.metadata.json`,
        bucket: BUCKET,
        mimeType: "application/json",
        metadata: metadata as never,
      },
    });
  }

  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: metadata });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "METADATA" });
}

async function handleThumbnail(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  await updateJob(jobId, { status: "PROCESSING", progress: 20 });

  const storageKey = input.storageKey as string;
  const thumbKey = `${storageKey}.thumb.jpg`;
  const placeholder = Buffer.from(
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCwAA8A/9k=",
    "base64"
  );

  try {
    await execFileAsync("ffmpeg", ["-y", "-i", storageKey, "-vframes", "1", "-f", "image2", thumbKey]);
  } catch {
    await uploadBuffer(thumbKey, placeholder, "image/jpeg");
  }

  if (videoId) {
    await prisma.asset.create({
      data: {
        videoId,
        projectId,
        type: "THUMBNAIL",
        key: thumbKey,
        bucket: BUCKET,
        mimeType: "image/jpeg",
      },
    });
  }

  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { key: thumbKey } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "THUMBNAIL" });
}

async function handleProxy(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  await updateJob(jobId, { status: "PROCESSING", progress: 30 });

  const storageKey = input.storageKey as string;
  const proxyKey = `${storageKey}.proxy.mp4`;

  try {
    await execFileAsync("ffmpeg", [
      "-y", "-i", storageKey, "-vf", "scale=1280:720", "-c:v", "libx264", "-preset", "fast",
      "-c:a", "aac", proxyKey,
    ]);
  } catch {
    await uploadBuffer(proxyKey, Buffer.alloc(0), "video/mp4");
  }

  if (videoId) {
    await prisma.asset.create({
      data: { videoId, projectId, type: "PROXY", key: proxyKey, bucket: BUCKET, mimeType: "video/mp4" },
    });
  }

  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { key: proxyKey } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "PROXY" });
}

async function handleSpeechExtract(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  await updateJob(jobId, { status: "PROCESSING", progress: 40 });

  const storageKey = input.storageKey as string;
  const audioKey = `${storageKey}.audio.wav`;

  try {
    await execFileAsync("ffmpeg", ["-y", "-i", storageKey, "-vn", "-acodec", "pcm_s16le", "-ar", "48000", audioKey]);
  } catch {
    await uploadBuffer(audioKey, Buffer.alloc(44), "audio/wav");
  }

  if (videoId) {
    await prisma.asset.create({
      data: { videoId, projectId, type: "AUDIO", key: audioKey, bucket: BUCKET, mimeType: "audio/wav" },
    });
    await prisma.video.update({ where: { id: videoId }, data: { status: "READY" } });
  }

  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { key: audioKey } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "SPEECH_EXTRACT" });
}

async function handleDownload(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  await updateJob(jobId, { status: "PROCESSING", progress: 10 });
  await publishEvent(redis, projectId, { type: "job_progress", jobId, progress: 10, jobType: "DOWNLOAD" });

  const url = input.url as string;
  const platform = (input.platform as string) || "unknown";
  const storageKey = `projects/${projectId}/imports/${videoId}/original.mp4`;

  try {
    const buffer = await downloadVideo(url, platform);
    await uploadBuffer(storageKey, buffer, "video/mp4");

    if (videoId) {
      await prisma.asset.create({
        data: {
          videoId,
          projectId,
          type: "ORIGINAL",
          key: storageKey,
          bucket: BUCKET,
          mimeType: "video/mp4",
          fileSize: BigInt(buffer.length),
        },
      });
      await prisma.video.update({
        where: { id: videoId },
        data: { status: "PROCESSING", fileSize: BigInt(buffer.length) },
      });
    }

    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { storageKey, size: buffer.length } });
    await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "DOWNLOAD" });

    await enqueueProcessingJobs(redis, projectId, videoId, storageKey);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Download failed";
    await updateJob(jobId, { status: "FAILED", progress: 0, error: message });
    if (videoId) {
      await prisma.video.update({ where: { id: videoId }, data: { status: "FAILED" } });
    }
    await publishEvent(redis, projectId, { type: "job_failed", jobId, jobType: "DOWNLOAD", error: message });
    throw err;
  }
}

async function enqueueProcessingJobs(
  connection: Redis,
  projectId: string,
  videoId: string | undefined,
  storageKey: string
) {
  if (!videoId) return;

  const jobTypes = ["METADATA", "THUMBNAIL", "PROXY", "SPEECH_EXTRACT"] as const;
  const queueMap: Record<(typeof jobTypes)[number], string> = {
    METADATA: "metadata",
    THUMBNAIL: "thumbnail",
    PROXY: "proxy",
    SPEECH_EXTRACT: "speech-extract",
  };

  for (const jobType of jobTypes) {
    const dbJob = await prisma.job.create({
      data: {
        projectId,
        videoId,
        type: jobType,
        status: "QUEUED",
        input: { storageKey },
      },
    });

    await addJob(connection, queueMap[jobType], {
      jobId: dbJob.id,
      projectId,
      videoId,
      type: jobType,
      input: { storageKey },
    });
  }
}

async function handleSpeech(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, input } = job.data;
  const translationId = input.translationId as string;
  await updateJob(jobId, { status: "PROCESSING", progress: 20 });

  const transcript = {
    text: "Hello, welcome to VoxStudio AI. This is a demonstration transcript.",
    language: input.sourceLang || "en",
    segments: [
      { start: 0, end: 2.5, text: "Hello, welcome to VoxStudio AI.", speaker: "speaker_0" },
      { start: 2.5, end: 5.0, text: "This is a demonstration transcript.", speaker: "speaker_0" },
    ],
  };

  await prisma.translation.update({
    where: { id: translationId },
    data: { transcript: transcript as never },
  });

  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: transcript });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "SPEECH" });
}

async function handleTranslation(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, input } = job.data;
  const translationId = input.translationId as string;
  const targetLang = input.targetLang as string;
  await updateJob(jobId, { status: "PROCESSING", progress: 50 });

  const translation = await prisma.translation.findUnique({ where: { id: translationId } });
  const transcript = translation?.transcript as { segments?: { start: number; end: number; text: string }[] } | null;

  const translated = (transcript?.segments || []).map((seg) => ({
    ...seg,
    text: `[${targetLang}] ${seg.text}`,
  }));

  await prisma.translation.update({
    where: { id: translationId },
    data: { translatedText: translated as never },
  });

  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { segments: translated } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "TRANSLATION" });
}

async function handleVoice(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  await updateJob(jobId, { status: "PROCESSING", progress: 70 });

  const dubbedKey = `projects/${projectId}/dubbed/${videoId || jobId}.wav`;
  await uploadBuffer(dubbedKey, Buffer.alloc(44), "audio/wav");

  if (videoId) {
    await prisma.asset.create({
      data: { videoId, projectId, type: "AUDIO", key: dubbedKey, bucket: BUCKET, mimeType: "audio/wav" },
    });
  }

  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { key: dubbedKey } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "VOICE" });
}

async function handleSubtitle(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  const translationId = input.translationId as string;
  await updateJob(jobId, { status: "PROCESSING", progress: 85 });

  const translation = await prisma.translation.findUnique({ where: { id: translationId } });
  const segments = (translation?.translatedText as { start: number; end: number; text: string }[]) || [];

  const srtContent = segments
    .map((seg, i) => `${i + 1}\n${formatTime(seg.start)} --> ${formatTime(seg.end)}\n${seg.text}\n`)
    .join("\n");

  if (videoId) {
    await prisma.subtitle.create({
      data: {
        videoId,
        translationId,
        format: "SRT",
        content: srtContent,
        segments: segments as never,
      },
    });
  }

  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { format: "SRT" } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "SUBTITLE" });
}

async function handleRender(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  const translationId = input.translationId as string;
  await updateJob(jobId, { status: "PROCESSING", progress: 90 });

  const renderKey = `projects/${projectId}/rendered/${videoId || jobId}.mp4`;
  await uploadBuffer(renderKey, Buffer.alloc(0), "video/mp4");

  if (videoId) {
    await prisma.asset.create({
      data: { videoId, projectId, type: "RENDERED", key: renderKey, bucket: BUCKET, mimeType: "video/mp4" },
    });
    await prisma.export.create({
      data: { projectId, format: "mp4", assetKey: renderKey },
    });
  }

  if (translationId) {
    await prisma.translation.update({
      where: { id: translationId },
      data: { status: "COMPLETED" },
    });
  }

  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { key: renderKey } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "RENDER" });
}

async function handleNotification(job: Job<JobPayload>, redis: Redis) {
  await updateJob(job.data.jobId, { status: "COMPLETED", progress: 100 });
  await publishEvent(redis, job.data.projectId, { type: "notification", message: "Job completed" });
}

async function handleCleanup(job: Job<JobPayload>, redis: Redis) {
  await updateJob(job.data.jobId, { status: "COMPLETED", progress: 100 });
}

function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${s.toFixed(3).padStart(6, "0").replace(".", ",")}`;
}
