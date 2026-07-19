/**
 * Lip Sync engine — Wav2Lip / MuseTalk integration.
 * Synchronizes mouth movement to generated dialogue audio.
 */

import { execFile } from "node:child_process";
import { mkdtemp, writeFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { downloadBuffer, uploadBuffer } from "./storage.js";

const execFileAsync = promisify(execFile);

export interface LipSyncInput {
  videoKey: string;
  audioKey: string;
  faceDetection?: {
    bbox?: { x: number; y: number; width: number; height: number };
  };
}

export interface LipSyncResult {
  outputKey: string;
  duration: number;
  method: "wav2lip" | "muse-talk" | "ffmpeg" | "passthrough";
}

/**
 * Main lip-sync entry point.
 * Tries Wav2Lip first, falls back to ffmpeg wave overlay, then passthrough.
 */
export async function lipSyncVideo(input: LipSyncInput): Promise<LipSyncResult> {
  const { videoKey, audioKey } = input;

  const outputKey = videoKey.replace(/(\.\w+)?$/, ".lipsync.mp4");

  const wav2lipEnabled = process.env.LIPSYNC_ENABLED === "true";
  const wav2lipScript = process.env.WAV2LIP_SCRIPT || "";
  const wav2lipCheckpoint = process.env.WAV2LIP_CHECKPOINT || "";
  const museTalkEnabled = process.env.MUSETALK_ENABLED === "true";

  const tmpDir = await mkdtemp(join(tmpdir(), "vox-lipsync-"));
  const tmpVideo = join(tmpDir, "input.mp4");
  const tmpAudio = join(tmpDir, "input.wav");
  const tmpOutput = join(tmpDir, "output.mp4");

  try {
    const videoBuf = await downloadBuffer(videoKey);
    const audioBuf = await downloadBuffer(audioKey);

    await writeFile(tmpVideo, videoBuf);
    await writeFile(tmpAudio, audioBuf);

    if (wav2lipEnabled && wav2lipScript && wav2lipCheckpoint) {
      try {
        return await runWav2Lip(tmpDir, tmpVideo, tmpAudio, tmpOutput, outputKey);
      } catch (err) {
        console.warn("Wav2Lip failed, falling back to ffmpeg overlay:", err);
      }
    }

    if (museTalkEnabled) {
      try {
        return await runMuseTalk(tmpDir, tmpVideo, tmpAudio, tmpOutput, outputKey);
      } catch (err) {
        console.warn("MuseTalk failed, falling back to ffmpeg overlay:", err);
      }
    }

    return await runFFmpegOverlay(tmpDir, tmpVideo, tmpAudio, tmpOutput, outputKey);
  } finally {
    cleanTmpDir(tmpDir, [tmpVideo, tmpAudio, tmpOutput]);
  }
}

/**
 * Wav2Lip inference via subprocess.
 * Expects: python inference.py --checkpoint_path <ckpt> --face <video> --audio <wav> --outfile <out>
 */
async function runWav2Lip(
  tmpDir: string,
  videoPath: string,
  audioPath: string,
  outputPath: string,
  outputKey: string,
): Promise<LipSyncResult> {
  const script = process.env.WAV2LIP_SCRIPT!;
  const checkpoint = process.env.WAV2LIP_CHECKPOINT!;
  const wav2lipDir = process.env.WAV2LIP_DIR || "";

  const args = [
    script,
    "--checkpoint_path", checkpoint,
    "--face", videoPath,
    "--audio", audioPath,
    "--outfile", outputPath,
  ];

  if (wav2lipDir) {
    args.unshift("-m", "Wav2Lip", "&&", "python");
    // Run from within the Wav2Lip directory
    await execFileAsync("bash", [
      "-c",
      `cd "${wav2lipDir}" && python ${args.slice(2).join(" ")}`,
    ]);
  } else {
    await execFileAsync("python", args);
  }

  const resultBuf = await import("node:fs/promises").then((fs) => fs.readFile(outputPath));
  await uploadBuffer(outputKey, resultBuf, "video/mp4");

  const { stdout } = await execFileAsync("ffprobe", [
    "-v", "quiet", "-print_format", "json", "-show_format", outputPath,
  ]);
  const probe = JSON.parse(stdout);
  const duration = parseFloat(probe.format?.duration || "0");

  return { outputKey, duration, method: "wav2lip" };
}

/**
 * MuseTalk inference placeholder.
 * Replace with actual MuseTalk API call or subprocess.
 */
async function runMuseTalk(
  tmpDir: string,
  videoPath: string,
  audioPath: string,
  outputPath: string,
  outputKey: string,
): Promise<LipSyncResult> {
  const museTalkUrl = process.env.MUSETALK_URL || "http://localhost:8200";

  const res = await fetch(`${museTalkUrl}/v1/lipsync`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ video_path: videoPath, audio_path: audioPath }),
  });

  if (!res.ok) {
    throw new Error(`MuseTalk API error: ${res.status}`);
  }

  const data = (await res.json()) as { output_path?: string; duration?: number };

  if (data.output_path) {
    const resultBuf = await import("node:fs/promises").then((fs) => fs.readFile(data.output_path!));
    await uploadBuffer(outputKey, resultBuf, "video/mp4");
  }

  return { outputKey, duration: data.duration || 0, method: "muse-talk" };
}

/**
 * Fallback: use ffmpeg to overlay audio onto video (no lip-sync, just audio replacement).
 */
async function runFFmpegOverlay(
  tmpDir: string,
  videoPath: string,
  audioPath: string,
  outputPath: string,
  outputKey: string,
): Promise<LipSyncResult> {
  await execFileAsync("ffmpeg", [
    "-y",
    "-i", videoPath,
    "-i", audioPath,
    "-c:v", "copy",
    "-c:a", "aac",
    "-map", "0:v:0",
    "-map", "1:a:0",
    "-shortest",
    outputPath,
  ]);

  const resultBuf = await import("node:fs/promises").then((fs) => fs.readFile(outputPath));
  await uploadBuffer(outputKey, resultBuf, "video/mp4");

  const { stdout } = await execFileAsync("ffprobe", [
    "-v", "quiet", "-print_format", "json", "-show_format", outputPath,
  ]);
  const probe = JSON.parse(stdout);
  const duration = parseFloat(probe.format?.duration || "0");

  return { outputKey, duration, method: "ffmpeg" };
}

function cleanTmpDir(tmpDir: string, files: string[]) {
  for (const f of files) {
    unlink(f).catch(() => undefined);
  }
  rmdir(tmpDir).catch(() => undefined);
}
