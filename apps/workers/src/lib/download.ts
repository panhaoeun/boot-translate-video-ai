import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function downloadVideo(url: string, platform: string): Promise<Buffer> {
  if (platform === "direct" || platform === "hls" || platform === "unknown") {
    const response = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        Accept: "video/*,application/octet-stream,*/*",
      },
      redirect: "follow",
    });
    if (!response.ok) {
      throw new Error(`Failed to download video (${response.status} ${response.statusText})`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0) {
      throw new Error("Downloaded file is empty");
    }
    return buffer;
  }

  try {
    const { stdout } = await execFileAsync(
      "yt-dlp",
      ["-f", "best[ext=mp4]/best", "--no-playlist", "-o", "-", url],
      { maxBuffer: 100 * 1024 * 1024, encoding: "buffer" as BufferEncoding }
    );
    const buffer = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
    if (!buffer.length) {
      throw new Error("yt-dlp returned empty output");
    }
    return buffer;
  } catch {
    throw new Error(
      `Import from ${platform} requires yt-dlp. Install with: brew install yt-dlp`
    );
  }
}
