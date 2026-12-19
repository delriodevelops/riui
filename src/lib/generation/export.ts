import "server-only";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { BadRequest, getMediaIndex, getProject, mediaPath, saveMedia } from "@/lib/store/store";
import { EDIT_FPS, buildTimeline, keyframeOf } from "@/lib/domain/timeline";
import { inspectCutVideos, stillFrame } from "./cut-media";

const run = promisify(execFile);

/**
 * Render the same timeline the editor plays. Normalize each segment, then encode audio
 * once across the whole cut so encoder delay does not accumulate at the joins.
 */
export async function exportCut(projectId: string) {
  const project = await getProject(projectId);
  if (!project) throw new BadRequest("Proyecto no encontrado");
  const aspect = project.settings.aspect;
  const resolution = Number.parseInt(project.settings.videoResolution, 10) || 720;
  const [horizontal, vertical] = aspect.split(":").map(Number);
  const even = (size: number) => 2 * Math.round(size / 2);
  const w = aspect === "9:16" ? resolution : even(resolution * horizontal / vertical);
  const h = aspect === "9:16" ? even(resolution * vertical / horizontal) : resolution;
  const media = await getMediaIndex();
  const videos = await inspectCutVideos(project.shots, media);
  const timeline = buildTimeline(project, Object.fromEntries(Object.entries(videos).map(([id, video]) => [id, video.frames])));
  const missing: string[] = [];
  if (!timeline.some(({ shot, mediaId }) => mediaId || media[keyframeOf(shot) ?? ""]?.type === "image")) {
    throw new BadRequest("Añade un vídeo o un fotograma para exportar el montaje");
  }

  const dir = path.join(os.tmpdir(), `riui-cut-${randomUUID()}`);
  await fs.mkdir(dir, { recursive: true });
  try {
    const parts: string[] = [];
    for (const [i, entry] of timeline.entries()) {
      const { shot, mediaId, range, duration } = entry;
      const seconds = duration / EDIT_FPS;
      const out = path.join(dir, `${String(i).padStart(3, "0")}.mkv`);
      const vf = `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p,fps=${EDIT_FPS},tpad=stop_mode=clone:stop=${duration}`;
      const still = media[keyframeOf(shot) ?? ""];
      let input: string[];
      if (mediaId) input = ["-ss", String(range.in / EDIT_FPS), "-i", mediaPath(media[mediaId])];
      else if (still?.type === "image") {
        const file = path.join(dir, `${i}.png`);
        await stillFrame(still).toFile(file);
        input = ["-framerate", String(EDIT_FPS), "-i", file];
      }
      else {
        missing.push(shot.title);
        input = ["-f", "lavfi", "-i", `color=c=black:s=${w}x${h}:r=${EDIT_FPS}`];
      }
      const hasAudio = !!mediaId && videos[mediaId].audio;
      await run("ffmpeg", [
        "-v", "error", "-y", ...input,
        ...(hasAudio ? [] : ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]),
        "-map", "0:v:0", "-map", hasAudio ? "0:a:0" : "1:a:0",
        "-t", String(seconds), "-vf", vf, "-af", "apad", "-c:v", "libx264",
        "-preset", "veryfast", "-crf", "18", "-c:a", "pcm_s16le", "-ar", "48000", "-ac", "2", out,
      ]);
      parts.push(out);
    }
    const list = path.join(dir, "list.txt");
    await fs.writeFile(list, parts.map((p, i) => `file '${path.basename(p)}'\nduration ${timeline[i].duration / EDIT_FPS}`).join("\n"));
    const final = path.join(dir, "cut.mp4");
    await run("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-i", list, "-c:v", "copy", "-c:a", "aac", "-movflags", "+faststart", final]);
    const result = await saveMedia(await fs.readFile(final), "video/mp4");
    return { mediaId: result.id, clips: timeline.length, missing };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
