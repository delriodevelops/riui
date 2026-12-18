import "server-only";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";
import { EDIT_FPS, videoOf } from "@/lib/domain/timeline";
import type { Media, Shot } from "@/lib/domain/types";
import { BadRequest, getMediaIndex, mediaPath } from "@/lib/store/store";

const run = promisify(execFile);

export async function inspectVideo(media: Media) {
  const { stdout } = await run("ffprobe", [
    "-v", "error", "-show_entries", "stream=codec_type,duration:format=duration", "-of", "json", mediaPath(media),
  ]);
  const { streams, format } = JSON.parse(stdout) as {
    streams: { codec_type: string; duration?: string }[];
    format?: { duration: string };
  };
  const video = streams.find((s) => s.codec_type === "video");
  const seconds = Number(video?.duration) || Number(format?.duration);
  if (!video || !Number.isFinite(seconds) || seconds <= 0) throw new Error("No se pudo leer la duración del vídeo");
  return { frames: Math.max(1, Math.floor(seconds * EDIT_FPS + 0.001)), audio: streams.some((s) => s.codec_type === "audio") };
}

export async function inspectCutVideos(shots: Shot[], index?: Record<string, Media>) {
  const media = index ?? await getMediaIndex();
  const videos: Record<string, Awaited<ReturnType<typeof inspectVideo>>> = {};
  for (const shot of shots) {
    const id = videoOf(shot);
    if (!id || videos[id]) continue;
    try {
      if (media[id]?.type !== "video") throw new Error("Vídeo no encontrado");
      videos[id] = await inspectVideo(media[id]);
    } catch (error) {
      const detail = (error as NodeJS.ErrnoException).code === "ENOENT"
        ? "hace falta ffprobe o falta el archivo"
        : "no se pudo leer el vídeo";
      throw new BadRequest(`«${shot.title}»: ${detail}.`);
    }
  }
  return videos;
}

export async function videoPoster(media: Media, frame: number) {
  const { stdout } = await run("ffmpeg", [
    "-v", "error", "-ss", String(frame / EDIT_FPS), "-threads", "2", "-i", mediaPath(media),
    "-map", "0:v:0", "-frames:v", "1", "-vf", "scale=384:-2", "-threads", "1", "-f", "image2pipe", "-vcodec", "mjpeg", "-",
  ], { encoding: "buffer", timeout: 10000 });
  return stdout;
}

/** Decode one image even when an uploaded file has several frames. */
export const stillFrame = (media: Media) => sharp(mediaPath(media)).rotate().png();
