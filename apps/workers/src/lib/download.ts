import { spawn, execFile, execFileSync } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const YTDLP_PLATFORMS = new Set([
  "youtube",
  "tiktok",
  "facebook",
  "instagram",
  "vimeo",
  "twitch",
  "x",
  "hls",
]);

export type DownloadProgress = (percent: number) => void;

export type DownloadResult = {
  filePath: string;
  workDir: string;
  title: string | null;
  size: number;
  cleanup: () => Promise<void>;
};

let aria2cAvailable: boolean | null = null;
let ffmpegAvailable: boolean | null = null;

function hasAria2c(): boolean {
  if (aria2cAvailable !== null) return aria2cAvailable;
  try {
    execFileSync("aria2c", ["--version"], { stdio: "ignore" });
    aria2cAvailable = true;
  } catch {
    aria2cAvailable = false;
  }
  return aria2cAvailable;
}

function hasFfmpeg(): boolean {
  if (ffmpegAvailable !== null) return ffmpegAvailable;
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    ffmpegAvailable = true;
  } catch {
    ffmpegAvailable = false;
  }
  return ffmpegAvailable;
}

export async function downloadVideo(
  url: string,
  platform: string,
  onProgress?: DownloadProgress
): Promise<DownloadResult> {
  if (YTDLP_PLATFORMS.has(platform) || platform === "unknown") {
    try {
      return await downloadWithYtDlp(url, onProgress);
    } catch (err) {
      if (platform === "unknown" || platform === "hls") {
        try {
          return await downloadDirect(url, onProgress);
        } catch {
          // Prefer the original yt-dlp error for webpage URLs.
        }
      }
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Import from ${platform} failed. Ensure yt-dlp is installed` +
          `${hasFfmpeg() ? "" : " (ffmpeg recommended for best quality)"}` +
          `. Details: ${detail}`
      );
    }
  }

  return downloadDirect(url, onProgress);
}

async function downloadDirect(url: string, onProgress?: DownloadProgress): Promise<DownloadResult> {
  onProgress?.(5);
  const workDir = await mkdtemp(join(tmpdir(), "vox-import-"));
  const filePath = join(workDir, "video.mp4");

  const response = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      Accept: "video/*,application/octet-stream,*/*",
    },
    redirect: "follow",
  });
  if (!response.ok) {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    throw new Error(`Failed to download video (${response.status} ${response.statusText})`);
  }

  const total = Number(response.headers.get("content-length") || 0);
  let received = 0;
  const progressTap = new Transform({
    transform(chunk, _enc, cb) {
      received += chunk.length;
      if (total > 0) {
        onProgress?.(Math.min(90, Math.round((received / total) * 90)));
      } else {
        onProgress?.(Math.min(85, 10 + Math.floor(received / (2 * 1024 * 1024))));
      }
      cb(null, chunk);
    },
  });

  if (!response.body) {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    throw new Error("Downloaded file is empty");
  }

  const nodeBody =
    typeof (response.body as { getReader?: unknown }).getReader === "function"
      ? Readable.fromWeb(response.body as import("node:stream/web").ReadableStream)
      : (response.body as unknown as NodeJS.ReadableStream);

  await pipeline(nodeBody, progressTap, createWriteStream(filePath));
  const info = await stat(filePath);
  if (info.size === 0) {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    throw new Error("Downloaded file is empty");
  }

  onProgress?.(92);
  return {
    filePath,
    workDir,
    title: null,
    size: info.size,
    cleanup: async () => {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    },
  };
}

function buildYtDlpArgs(url: string, outputPath: string): string[] {
  // Prefer a single progressive file so ffmpeg is NOT required.
  // Format 18 = 360p mp4 progressive (fast + reliable). Then 720p bundles if ffmpeg exists.
  const format = hasFfmpeg()
    ? "b[height<=720][ext=mp4]/bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720]/best[height<=720]/best"
    : "b[height<=720][ext=mp4]/best[ext=mp4]/best[height<=720]/best";

  const args = [
    "-f",
    format,
    "--no-playlist",
    "--no-warnings",
    "--no-mtime",
    "--geo-bypass",
    "--retries",
    "5",
    "--fragment-retries",
    "5",
    "--concurrent-fragments",
    "8",
    "--newline",
    "--print",
    "before_dl:%(title)s",
    "-o",
    outputPath,
  ];

  if (hasFfmpeg()) {
    args.push("--merge-output-format", "mp4");
  }

  if (hasAria2c()) {
    args.push(
      "--downloader",
      "aria2c",
      "--downloader-args",
      "aria2c:-x 16 -s 16 -k 1M -j 16 --file-allocation=none"
    );
  }

  args.push(url);
  return args;
}

function parseDownloadPercent(line: string): number | null {
  const match = line.match(/\[download\]\s+(\d+(?:\.\d+)?)%/);
  if (!match) return null;
  const pct = Number(match[1]);
  if (!Number.isFinite(pct)) return null;
  return Math.max(5, Math.min(90, Math.round(pct * 0.9)));
}

async function downloadWithYtDlp(url: string, onProgress?: DownloadProgress): Promise<DownloadResult> {
  const workDir = await mkdtemp(join(tmpdir(), "vox-import-"));
  const outputPath = join(workDir, "video.mp4");
  onProgress?.(5);

  let title: string | null = null;
  let lastProgress = 5;
  let stderrTail = "";

  await new Promise<void>((resolve, reject) => {
    const child = spawn("yt-dlp", buildYtDlpArgs(url, outputPath), {
      stdio: ["ignore", "pipe", "pipe"],
    });

    const timeout = setTimeout(
      () => {
        child.kill("SIGKILL");
        reject(new Error("yt-dlp timed out after 10 minutes"));
      },
      10 * 60 * 1000
    );

    const onLine = (chunk: Buffer, fromStderr: boolean) => {
      const text = chunk.toString("utf8");
      if (fromStderr) {
        stderrTail = (stderrTail + text).slice(-2000);
      }
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        if (!fromStderr && !title && !trimmed.startsWith("[")) {
          title = trimmed;
        }

        const pct = parseDownloadPercent(trimmed);
        if (pct !== null && pct >= lastProgress) {
          lastProgress = pct;
          onProgress?.(pct);
        }
      }
    };

    child.stdout.on("data", (c: Buffer) => onLine(c, false));
    child.stderr.on("data", (c: Buffer) => onLine(c, true));

    child.on("error", (err) => {
      clearTimeout(timeout);
      reject(err);
    });

    child.on("close", (code) => {
      clearTimeout(timeout);
      if (code === 0) resolve();
      else {
        const hint = stderrTail.trim().split(/\r?\n/).filter(Boolean).slice(-4).join(" | ");
        reject(new Error(`yt-dlp exited with code ${code}${hint ? `: ${hint}` : ""}`));
      }
    });
  });

  let filePath = outputPath;
  try {
    const info = await stat(outputPath);
    if (info.size === 0) throw new Error("empty");
  } catch {
    const files = await readdir(workDir);
    // Prefer merged/complete mp4, then largest media file.
    const media = files
      .filter((name) => /\.(mp4|webm|mkv|mov|m4a)$/i.test(name))
      .sort((a, b) => {
        const score = (n: string) => (n === "video.mp4" ? 2 : /\.mp4$/i.test(n) ? 1 : 0);
        return score(b) - score(a);
      });

    if (!media.length) {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
      throw new Error("yt-dlp finished but no video file was found");
    }

    // Pick largest matching media file.
    let best = media[0];
    let bestSize = 0;
    for (const name of media) {
      const s = await stat(join(workDir, name));
      if (s.size > bestSize) {
        bestSize = s.size;
        best = name;
      }
    }
    filePath = join(workDir, best);
  }

  const info = await stat(filePath);
  onProgress?.(92);

  return {
    filePath,
    workDir,
    title,
    size: info.size,
    cleanup: async () => {
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    },
  };
}

export async function downloadVideoBuffer(url: string, platform: string): Promise<Buffer> {
  const result = await downloadVideo(url, platform);
  try {
    return await readFile(result.filePath);
  } finally {
    await result.cleanup();
  }
}

export function createFileReadStream(filePath: string) {
  return createReadStream(filePath);
}

export async function probeTitle(url: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      "yt-dlp",
      ["--print", "%(title)s", "--no-playlist", "--skip-download", "--no-warnings", url],
      { timeout: 20_000, maxBuffer: 256 * 1024 }
    );
    return String(stdout || "").trim().split("\n").filter(Boolean).at(0) || null;
  } catch {
    return null;
  }
}
