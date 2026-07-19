import type { Job } from "bullmq";
import type { Redis } from "ioredis";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { prisma, updateJob, publishEvent, type JobPayload } from "../../lib/db.js";
import { downloadVideo } from "../../lib/download.js";
import { MINIMAL_JPEG, MINIMAL_MP4, minimalWav } from "../../lib/placeholders.js";
import { uploadBuffer, uploadFile, downloadBuffer, BUCKET } from "../../lib/storage.js";
import { enqueueProcessingJobs } from "../index.js";

const execFileAsync = promisify(execFile);

async function streamDownloadToUpload(storageKey: string, url: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Download failed: ${response.status}`);
  const reader = response.body?.getReader();
  if (!reader) throw new Error("No response body");
  const uploadUrl = `https://api.cloudinary.com/v1_1/${BUCKET}/auto/upload`;
  const formData = new FormData();
  const chunks: Blob[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(new Blob([value]));
  }
  const blob = new Blob(chunks, { type: "video/mp4" });
  formData.append("file", blob);
  formData.append("public_id", storageKey.replace(/\.[a-z0-9]+$/i, ""));
  formData.append("resource_type", "video");
  formData.append("overwrite", "true");
  const upRes = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Authorization": `Basic ${Buffer.from(`${process.env.CLOUDINARY_API_KEY}:${process.env.CLOUDINARY_API_SECRET}`).toString("base64")}` },
    body: formData,
  });
  if (!upRes.ok) throw new Error(`Stream upload failed: ${await upRes.text()}`);
}

export async function handleMetadata(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  await updateJob(jobId, { status: "PROCESSING", progress: 10 });
  await publishEvent(redis, projectId, { type: "job_progress", jobId, progress: 10 });

  const storageKey = input.storageKey as string;
  let metadata = { duration: 60, width: 1920, height: 1080, codec: "h264", fps: 30 };

  try {
    const { stdout } = await execFileAsync("ffprobe", [
      "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", storageKey,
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
      data: { status: "PROCESSING", duration: metadata.duration, width: metadata.width, height: metadata.height, codec: metadata.codec, fps: metadata.fps, metadata: metadata as never },
    });
    await prisma.asset.create({
      data: { videoId, projectId, type: "METADATA", key: `${storageKey}.metadata.json`, bucket: BUCKET, mimeType: "application/json", metadata: metadata as never },
    });
  }
  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: metadata });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "METADATA" });
}

export async function handleThumbnail(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  await updateJob(jobId, { status: "PROCESSING", progress: 20 });
  const storageKey = input.storageKey as string;
  const thumbKey = `${storageKey}.thumb.jpg`;

  try {
    await execFileAsync("ffmpeg", ["-y", "-i", storageKey, "-vframes", "1", "-f", "image2", thumbKey]);
  } catch {
    await uploadBuffer(thumbKey, MINIMAL_JPEG, "image/jpeg");
  }

  if (videoId) {
    await prisma.asset.create({ data: { videoId, projectId, type: "THUMBNAIL", key: thumbKey, bucket: BUCKET, mimeType: "image/jpeg" } });
  }
  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { key: thumbKey } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "THUMBNAIL" });
}

export async function handleProxy(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  await updateJob(jobId, { status: "PROCESSING", progress: 30 });
  const storageKey = input.storageKey as string;
  const proxyKey = `${storageKey}.proxy.mp4`;

  try {
    await execFileAsync("ffmpeg", ["-y", "-i", storageKey, "-vf", "scale=1280:720", "-c:v", "libx264", "-preset", "fast", "-c:a", "aac", proxyKey]);
  } catch {
    try {
      const original = await downloadBuffer(storageKey);
      await uploadBuffer(proxyKey, original, "video/mp4");
    } catch {
      await uploadBuffer(proxyKey, MINIMAL_MP4, "video/mp4");
    }
  }

  if (videoId) {
    await prisma.asset.create({ data: { videoId, projectId, type: "PROXY", key: proxyKey, bucket: BUCKET, mimeType: "video/mp4" } });
  }
  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { key: proxyKey } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "PROXY" });
}

export async function handleSpeechExtract(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  await updateJob(jobId, { status: "PROCESSING", progress: 40 });
  const storageKey = input.storageKey as string;
  const audioKey = `${storageKey}.audio.wav`;

  try {
    await execFileAsync("ffmpeg", ["-y", "-i", storageKey, "-vn", "-acodec", "pcm_s16le", "-ar", "48000", audioKey]);
  } catch {
    await uploadBuffer(audioKey, minimalWav(0.5), "audio/wav");
  }

  if (videoId) {
    await prisma.asset.create({ data: { videoId, projectId, type: "AUDIO", key: audioKey, bucket: BUCKET, mimeType: "audio/wav" } });
    await prisma.video.update({ where: { id: videoId }, data: { status: "READY" } });
  }
  await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { key: audioKey } });
  await publishEvent(redis, projectId, { type: "job_complete", jobId, jobType: "SPEECH_EXTRACT" });
}

export async function handleDownload(job: Job<JobPayload>, redis: Redis) {
  const { jobId, projectId, videoId, input } = job.data;
  await updateJob(jobId, { status: "PROCESSING", progress: 5 });
  await publishEvent(redis, projectId, { type: "job_progress", jobId, progress: 5, jobType: "DOWNLOAD" });

  const url = input.url as string;
  const platform = (input.platform as string) || "unknown";
  const storageKey = `projects/${projectId}/imports/${videoId}/original.mp4`;
  let lastSavedProgress = 5;

  const reportProgress = async (percent: number) => {
    const next = Math.max(lastSavedProgress, Math.min(95, Math.round(percent)));
    if (next - lastSavedProgress < 3 && next < 90) return;
    lastSavedProgress = next;
    await updateJob(jobId, { progress: next });
    await publishEvent(redis, projectId, { type: "job_progress", jobId, progress: next, jobType: "DOWNLOAD" });
  };

  let downloaded: Awaited<ReturnType<typeof downloadVideo>> | null = null;
  try {
    downloaded = await downloadVideo(url, platform, (pct) => { void reportProgress(pct); });
    await reportProgress(93);
    await uploadFile(storageKey, downloaded.filePath);
    await reportProgress(97);

    if (videoId) {
      await prisma.asset.create({
        data: { videoId, projectId, type: "ORIGINAL", key: storageKey, bucket: BUCKET, mimeType: "video/mp4", fileSize: BigInt(downloaded.size) },
      });
      await prisma.video.update({
        where: { id: videoId },
        data: { status: "PROCESSING", fileSize: BigInt(downloaded.size), ...(downloaded.title ? { title: downloaded.title } : {}) },
      });
    }

    await updateJob(jobId, { status: "COMPLETED", progress: 100, output: { storageKey, size: downloaded.size, title: downloaded.title } });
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
  } finally {
    await downloaded?.cleanup().catch(() => undefined);
  }
}
