/**
 * BGM-preserving dialogue mix via ffmpeg (Phase 1: duck original under new dialogue).
 */

import { execFile } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface DialogueClip {
  startSec: number;
  endSec: number;
  wav: Buffer;
}

/**
 * Build a full-timeline dialogue stem (silence + placed segment WAVs),
 * then mix with original audio (ducked) and optionally mux into video.
 */
export async function mixDialogueOverOriginal(opts: {
  originalVideoOrAudio: Buffer;
  clips: DialogueClip[];
  durationSec: number;
  normalize?: boolean;
  outputVideo?: boolean;
}): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), "vox-mix-"));
  try {
    const originalPath = join(dir, "original.bin");
    const dialoguePath = join(dir, "dialogue.wav");
    const mixedPath = join(dir, opts.outputVideo ? "mixed.mp4" : "mixed.wav");
    await writeFile(originalPath, opts.originalVideoOrAudio);

    // Build dialogue timeline with adelay + amix of segments.
    const segmentPaths: string[] = [];
    const filterParts: string[] = [];
    for (let i = 0; i < opts.clips.length; i++) {
      const clip = opts.clips[i];
      const p = join(dir, `seg_${i}.wav`);
      await writeFile(p, clip.wav);
      segmentPaths.push(p);
      const delayMs = Math.max(0, Math.round(clip.startSec * 1000));
      filterParts.push(`[${i}:a]adelay=${delayMs}|${delayMs},apad=whole_dur=${opts.durationSec}[s${i}]`);
    }

    if (segmentPaths.length === 0) {
      // No dialogue — extract/normalize original audio only.
      const args = [
        "-y",
        "-i",
        originalPath,
        "-vn",
        "-ac",
        "1",
        "-ar",
        "48000",
      ];
      if (opts.normalize) args.push("-af", "loudnorm=I=-16:TP=-1.5:LRA=11");
      args.push(opts.outputVideo ? mixedPath : dialoguePath);
      if (opts.outputVideo) {
        // Remux original video with its audio
        await execFileAsync("ffmpeg", ["-y", "-i", originalPath, "-c", "copy", mixedPath]);
        return readFile(mixedPath);
      }
      await execFileAsync("ffmpeg", args);
      return readFile(dialoguePath);
    }

    const mixInputs = segmentPaths.map((_, i) => `[s${i}]`).join("");
    const dialogueFilter =
      filterParts.join(";") +
      `;${mixInputs}amix=inputs=${segmentPaths.length}:dropout_transition=0:normalize=0[dialogue]`;

    // First produce dialogue stem
    await execFileAsync("ffmpeg", [
      "-y",
      ...segmentPaths.flatMap((p) => ["-i", p]),
      "-filter_complex",
      dialogueFilter,
      "-map",
      "[dialogue]",
      "-ac",
      "1",
      "-ar",
      "48000",
      dialoguePath,
    ]);

    // Duck original under dialogue and mix
    const duckFilter = opts.normalize
      ? "[0:a]volume=0.35[bg];[1:a]volume=1.0[fg];[bg][fg]amix=inputs=2:duration=longest:dropout_transition=0,loudnorm=I=-16:TP=-1.5:LRA=11[out]"
      : "[0:a]volume=0.35[bg];[1:a]volume=1.0[fg];[bg][fg]amix=inputs=2:duration=longest:dropout_transition=0[out]";

    if (opts.outputVideo) {
      await execFileAsync("ffmpeg", [
        "-y",
        "-i",
        originalPath,
        "-i",
        dialoguePath,
        "-filter_complex",
        duckFilter,
        "-map",
        "0:v:0",
        "-map",
        "[out]",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-shortest",
        mixedPath,
      ]);
    } else {
      await execFileAsync("ffmpeg", [
        "-y",
        "-i",
        originalPath,
        "-i",
        dialoguePath,
        "-filter_complex",
        duckFilter,
        "-map",
        "[out]",
        "-ac",
        "2",
        "-ar",
        "48000",
        mixedPath,
      ]);
    }

    return readFile(mixedPath);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
