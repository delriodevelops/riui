import "server-only";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { BadRequest, getMedia, getProject, mediaPath, saveMedia } from "@/lib/store/store";

const run = promisify(execFile);

async function hasAudio(file: string) {
  const { stdout } = await run("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", file]);
  return stdout.trim().length > 0;
}

/**
 * The cut: every shot's current video in timeline order, normalised to one
 * size, frame rate and audio format (clips from different models differ), then
 * joined. Shots without video are listed so the user knows what is missing.
 */
export async function exportCut(projectId: string) {
  const project = await getProject(projectId);
  if (!project) throw new BadRequest("Proyecto no encontrado");
  const [w, h] = project.settings.aspect === "9:16" ? [720, 1280] : project.settings.aspect === "1:1" ? [1080, 1080] : project.settings.aspect === "4:3" ? [960, 720] : [1280, 720];
  const missing: string[] = [];
  const clips: string[] = [];
  for (const s of project.shots) {
    const m = s.video?.status === "done" && s.video.mediaId ? await getMedia(s.video.mediaId) : null;
    if (!m) missing.push(s.title);
    else clips.push(mediaPath(m));
  }
  if (!clips.length) throw new BadRequest("Ningún plano tiene vídeo todavía");

  const dir = path.join(os.tmpdir(), `riui-cut-${randomUUID()}`);
  await fs.mkdir(dir, { recursive: true });
  try {
    const parts: string[] = [];
    for (const [i, clip] of clips.entries()) {
      const out = path.join(dir, `${String(i).padStart(3, "0")}.mp4`);
      const vf = `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black,fps=24,format=yuv420p,setsar=1`;
      const audio = (await hasAudio(clip)) ? ["-i", clip] : ["-i", clip, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"];
      await run("ffmpeg", [
        "-v", "error", "-y", ...audio,
        "-map", "0:v:0", "-map", audio.length > 2 ? "1:a:0" : "0:a:0",
        "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
        "-c:a", "aac", "-ar", "48000", "-ac", "2", "-shortest", out,
      ]);
      parts.push(out);
    }
    const list = path.join(dir, "list.txt");
    await fs.writeFile(list, parts.map((p) => `file '${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"));
    const final = path.join(dir, "cut.mp4");
    await run("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", final]);
    const media = await saveMedia(await fs.readFile(final), "video/mp4");
    return { mediaId: media.id, clips: clips.length, missing };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
