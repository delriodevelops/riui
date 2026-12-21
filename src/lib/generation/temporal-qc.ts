import "server-only";
import { execFile } from "node:child_process";
import sharp from "sharp";
import type { Media, Shot, TemporalAudit, TemporalSample, TransitionAudit } from "@/lib/domain/types";
import { evaluateTemporal, evaluateTransition, expectedCutTimes, type FrameStats } from "@/lib/domain/temporal";
import { BadRequest, getMedia, getMediaIndex, getProject, mediaPath, newId, now, saveMedia, updateProject } from "@/lib/store/store";

/**
 * Local temporal QC with ffmpeg. No provider spend and no model call: duration,
 * scene-change timestamps, audio loudness and sampled frame luminance are
 * measured, and the pure evaluator reports pass/fail/unknown with evidence.
 */

const exec = (cmd: string, args: string[], buffer = false) =>
  new Promise<{ stdout: Buffer | string; stderr: string }>((resolve, reject) => {
    execFile(cmd, args, { encoding: buffer ? "buffer" : "utf8", maxBuffer: 32 * 1024 * 1024, timeout: 60_000 }, (error, stdout, stderr) => {
      if (error && (error as NodeJS.ErrnoException).code === "ENOENT") {
        reject(new BadRequest(`Falta ${cmd}. Instálalo en el PATH para el análisis temporal local.`));
        return;
      }
      if (error) {
        reject(new BadRequest(`${cmd} no pudo analizar el vídeo: ${String(stderr || error.message).slice(0, 300)}`));
        return;
      }
      resolve({ stdout, stderr: String(stderr ?? "") });
    });
  });

export async function probeVideo(pathname: string) {
  const { stdout } = await exec("ffprobe", [
    "-v", "error", "-show_entries", "stream=codec_type,width,height,duration:format=duration", "-of", "json", pathname,
  ]);
  const parsed = JSON.parse(String(stdout)) as {
    streams?: { codec_type?: string; width?: number; height?: number; duration?: string }[];
    format?: { duration?: string };
  };
  const video = parsed.streams?.find((stream) => stream.codec_type === "video");
  const seconds = Number(video?.duration) || Number(parsed.format?.duration);
  if (!video || !Number.isFinite(seconds) || seconds <= 0) throw new BadRequest("No se pudo leer la duración del vídeo.");
  return { durationS: seconds, hasAudio: !!parsed.streams?.some((stream) => stream.codec_type === "audio") };
}

export async function detectSceneCuts(pathname: string, durationS: number): Promise<number[]> {
  const { stderr } = await exec("ffmpeg", [
    "-hide_banner", "-nostats", "-i", pathname,
    "-filter:v", "select='gt(scene,0.30)',showinfo", "-an", "-f", "null", "-",
  ]);
  const cuts = new Set<number>();
  for (const match of stderr.matchAll(/pts_time:([0-9]+(?:\.[0-9]+)?)/g)) {
    const t = Number(match[1]);
    if (Number.isFinite(t) && t > 0.12 && t < durationS - 0.12) cuts.add(Math.round(t * 100) / 100);
  }
  return [...cuts].sort((a, b) => a - b);
}

export async function meanVolumeDb(pathname: string): Promise<number | null> {
  const { stderr } = await exec("ffmpeg", ["-hide_banner", "-nostats", "-i", pathname, "-af", "volumedetect", "-f", "null", "-"]);
  if (/mean_volume:\s*-inf\s*dB/i.test(stderr)) return null;
  const match = /mean_volume:\s*(-?[0-9.]+)\s*dB/i.exec(stderr);
  return match ? Number(match[1]) : null;
}

export async function grabFrameJpeg(pathname: string, atS: number): Promise<Buffer> {
  const { stdout } = await exec("ffmpeg", [
    "-v", "error", "-ss", String(Math.max(0, atS)), "-i", pathname,
    "-map", "0:v:0", "-frames:v", "1", "-vf", "scale=320:-2", "-f", "image2pipe", "-vcodec", "mjpeg", "-",
  ], true);
  const bytes = stdout as Buffer;
  if (!bytes.length) throw new BadRequest("No se pudo extraer un fotograma del clip.");
  return bytes;
}

async function frameLuma(bytes: Buffer): Promise<number> {
  const raw = await sharp(bytes).greyscale().resize(16, 16, { fit: "fill" }).raw().toBuffer();
  let sum = 0;
  for (const value of raw) sum += value;
  return Math.round((sum / raw.length) * 10) / 10;
}

export async function frameStats(bytes: Buffer): Promise<FrameStats> {
  const raw = await sharp(bytes).removeAlpha().resize(8, 8, { fit: "fill" }).raw().toBuffer();
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < raw.length; i += 3) { r += raw[i]; g += raw[i + 1]; b += raw[i + 2]; }
  const pixels = raw.length / 3;
  r /= pixels; g /= pixels; b /= pixels;
  return { r, g, b, luma: 0.2126 * r + 0.7152 * g + 0.0722 * b };
}

function findVideoGeneration(shot: Shot, generationId: string) {
  if (shot.video?.id === generationId && shot.video.status === "done" && shot.video.mediaId) return shot.video;
  if (shot.videoCandidate?.id === generationId && shot.videoCandidate.status === "done" && shot.videoCandidate.mediaId) return shot.videoCandidate;
  return shot.videoVersions.find((entry) => entry.id === generationId && entry.status === "done" && !!entry.mediaId);
}

export async function runTemporalAudit(projectId: string, shotId: string, generationId: string): Promise<TemporalAudit> {
  const project = await getProject(projectId);
  if (!project) throw new BadRequest("Proyecto no encontrado.");
  const shot = project.shots.find((entry) => entry.id === shotId);
  if (!shot) throw new BadRequest("Plano no encontrado.");
  const generation = findVideoGeneration(shot, generationId);
  if (!generation?.mediaId) throw new BadRequest("El clip no está terminado o cambió. Vuelve a analizarlo.");
  const media = await getMedia(generation.mediaId);
  if (!media || media.type !== "video") throw new BadRequest("El archivo del clip no es un vídeo.");
  const file = mediaPath(media);
  const { durationS, hasAudio } = await probeVideo(file);
  const detectedCutsS = await detectSceneCuts(file, durationS);
  const volume = hasAudio ? await meanVolumeDb(file) : null;
  const expectedCutsS = expectedCutTimes(shot);
  const sampleTimes = [...new Set([0.05, durationS / 2, Math.max(0.05, durationS - 0.15)].map((t) => Math.round(Math.min(t, Math.max(0, durationS - 0.05)) * 100) / 100))];
  const samples: TemporalSample[] = [];
  for (const atS of sampleTimes) {
    const jpeg = await grabFrameJpeg(file, atS);
    const saved = await saveMedia(jpeg, "image/jpeg");
    samples.push({ atS, mediaId: saved.id, luma: await frameLuma(jpeg) });
  }
  const audioSilent = !hasAudio || volume === null || volume <= -50;
  const evaluated = evaluateTemporal({
    durationS, expectedDurationS: shot.duration, expectedCutsS, detectedCutsS,
    audioPresent: hasAudio, audioSilent, meanVolumeDb: volume,
    dialogueLines: shot.dialogue.length,
    sampleLumas: samples.map((sample) => sample.luma ?? 0),
  });
  const audit: TemporalAudit = {
    id: newId("ta"), shotId, generationId, mediaId: generation.mediaId,
    expectedCutsS, detectedCutsS, cutDriftS: evaluated.cutDriftS,
    durationS: Math.round(durationS * 100) / 100, expectedDurationS: shot.duration,
    audio: { present: hasAudio, silent: audioSilent, meanVolumeDb: volume },
    dialogue: { expectedLines: shot.dialogue.length, hasAudio },
    samples, checks: evaluated.checks, createdAt: now(),
  };
  await updateProject(projectId, (current) => {
    const target = current.shots.find((entry) => entry.id === shotId);
    if (target) (target.temporalAudits ??= {})[generationId] = audit;
  });
  return audit;
}

/** Compare end frame of each clip with the start frame of the next narrative shot. */
export async function analyzeTransitions(projectId: string): Promise<TransitionAudit[]> {
  const project = await getProject(projectId);
  if (!project) throw new BadRequest("Proyecto no encontrado.");
  const index = await getMediaIndex();
  const stats = new Map<string, { first: FrameStats; last: FrameStats }>();
  for (const shot of project.shots) {
    const mediaId = shot.video?.status === "done" ? shot.video.mediaId : undefined;
    if (!mediaId || stats.has(mediaId)) continue;
    const media = index[mediaId];
    if (media?.type !== "video") continue;
    const { durationS } = await probeVideo(mediaPath(media));
    const [first, last] = await Promise.all([
      grabFrameJpeg(mediaPath(media), 0).then(frameStats),
      grabFrameJpeg(mediaPath(media), Math.max(0, durationS - 0.08)).then(frameStats),
    ]);
    stats.set(mediaId, { first, last });
  }
  const result: TransitionAudit[] = [];
  for (let i = 0; i < project.shots.length - 1; i++) {
    const from = project.shots[i], to = project.shots[i + 1];
    const fromMediaId = from.video?.status === "done" ? from.video.mediaId : undefined;
    const toMediaId = to.video?.status === "done" ? to.video.mediaId : undefined;
    if (!fromMediaId || !toMediaId) continue;
    const a = stats.get(fromMediaId), b = stats.get(toMediaId);
    if (!a || !b) continue;
    const check = evaluateTransition(a.last, b.first);
    result.push({ fromShotId: from.id, toShotId: to.id, fromMediaId, toMediaId, ...check, createdAt: now() });
  }
  await updateProject(projectId, (current) => { current.temporalTransitions = result; });
  return result;
}

export function temporalMedia(media: Media) {
  return media.type === "video" ? media : null;
}
