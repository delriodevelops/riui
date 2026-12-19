import "server-only";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { pixelsFor } from "./catalog";
import type { GenerationProvider, ImageRequest, JobState, SubmitResult, VideoRequest } from "./types";

/**
 * Free provider for trying the whole flow without spending credits.
 * Images: a flat gradient placeholder. Video: the start frame held still for
 * the requested duration. Both use ffmpeg, which must be on PATH.
 */

const run = promisify(execFile);
const jobs = new Map<string, JobState>();

async function ffmpeg(args: string[], ext: string): Promise<Buffer> {
  const out = path.join(os.tmpdir(), `riui-mock-${randomUUID()}.${ext}`);
  await run("ffmpeg", ["-v", "error", "-y", ...args, out]);
  const bytes = await fs.readFile(out);
  await fs.rm(out, { force: true });
  return bytes;
}

export const mockProvider: GenerationProvider = {
  id: "mock",
  label: "Simulado",
  available: () => true,

  async submitImage(req: ImageRequest): Promise<SubmitResult> {
    const jobId = `mock-${randomUUID()}`;
    const { width, height } = pixelsFor(req.aspect, 1280);
    try {
      const bytes = await ffmpeg(
        ["-f", "lavfi", "-i", `gradients=s=${width}x${height}:c0=0x2b2f33:c1=0x4a2a36:x0=0:y0=0:x1=${width}:y1=${height}`, "-frames:v", "1"],
        "png",
      );
      jobs.set(jobId, { status: "done", bytes, mime: "image/png" });
    } catch (e) {
      jobs.set(jobId, { status: "failed", error: `ffmpeg no disponible: ${(e as Error).message}` });
    }
    return { jobId, uploaded: {} };
  },

  async submitVideo(req: VideoRequest): Promise<SubmitResult> {
    const jobId = `mock-${randomUUID()}`;
    // Without a start frame (law 6 is a recommendation) the mock holds the first reference, or a plain field.
    const still = req.startFrame ?? req.refs[0];
    try {
      const input = still ? ["-loop", "1", "-i", still.path] : ["-f", "lavfi", "-i", "color=c=0x3a3a3a:s=1280x720"];
      const bytes = await ffmpeg(
        [...input, "-t", String(req.duration), "-r", "24", "-vf", "scale=1280:-2,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast"],
        "mp4",
      );
      jobs.set(jobId, { status: "done", bytes, mime: "video/mp4" });
    } catch (e) {
      jobs.set(jobId, { status: "failed", error: `ffmpeg falló: ${(e as Error).message}` });
    }
    return { jobId, uploaded: {} };
  },

  async poll(jobId: string): Promise<JobState> {
    return jobs.get(jobId) ?? { status: "failed", error: "Trabajo simulado perdido (el servidor se reinició)" };
  },
};
