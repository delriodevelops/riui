import "server-only";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { VOICE_MODELS, voiceModel } from "@/lib/providers/catalog";
import { getVoiceProvider } from "@/lib/providers/registry";
import { budgetWarning, invalidateBalances } from "./budget";
import { compileVoiceSheet } from "@/lib/prompting";
import { BadRequest, getLibrary, getMedia, mediaPath, saveMedia, updateLibrary, updateProject, now } from "@/lib/store/store";

/**
 * Voices (voicesheet-v1): a character's reference clip, its voice video (the
 * clip on a black frame, whole seconds, 720p: stage 4) and per-shot dialogue
 * lines read in that voice. TTS is cheap and synchronous, but it still runs
 * only when the user presses the button.
 */

const run = promisify(execFile);

export function pickModel(id?: string) {
  const m = (id && voiceModel(id)) || VOICE_MODELS.find((v) => getVoiceProvider(v.provider).available());
  if (!m) throw new BadRequest("No hay proveedor de voz: añade la clave de ElevenLabs o de Krea en Ajustes");
  const p = getVoiceProvider(m.provider);
  if (!p.available()) throw new BadRequest(`${p.label} no está configurado`);
  return { m, p };
}

/** ElevenLabs bills about one credit per character and refuses when there are not enough: say so before calling. */
async function assertCredits(provider: string, text: string) {
  const w = await budgetWarning(provider, text.length, "credits");
  if (w) throw new BadRequest(`${w} Recarga o acorta el texto.`);
}

async function durationOf(file: string): Promise<number> {
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file]);
  return parseFloat(stdout.trim()) || 0;
}

/** Audio on a black 1280x720 frame, length rounded up to whole seconds so no syllable is cut. */
export async function voiceVideo(audioMediaId: string) {
  const media = await getMedia(audioMediaId);
  if (!media) throw new BadRequest("Audio no encontrado");
  const src = mediaPath(media);
  const seconds = Math.max(2, Math.ceil(await durationOf(src)));
  const out = path.join(os.tmpdir(), `riui-voice-${randomUUID()}.mp4`);
  await run("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=black:s=1280x720:r=24:d=${seconds}`, "-i", src, "-t", String(seconds), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-af", "apad", out]);
  const bytes = await fs.readFile(out);
  await fs.rm(out, { force: true });
  return { media: await saveMedia(bytes, "video/mp4"), seconds };
}

/** Generate the character's reference clip from voice.sample, then its voice video. */
export async function generateCharacterVoice(assetId: string, modelId?: string) {
  const lib = await getLibrary();
  const asset = lib.assets.find((a) => a.id === assetId);
  if (!asset || asset.kind !== "character") throw new BadRequest("Solo los personajes tienen voz");
  if (!asset.voice?.sample.trim()) throw new BadRequest("Escribe primero la frase de muestra (el pangrama con etiquetas)");
  const { m, p } = pickModel(modelId);
  await assertCredits(m.provider, asset.voice.sample);
  const speech = await p.speak({ model: m.id, text: asset.voice.sample, voiceId: asset.voice.voiceId });
  invalidateBalances();
  const clip = await saveMedia(speech.bytes, speech.mime);
  const video = await voiceVideo(clip.id);
  await updateLibrary((l) => {
    const a = l.assets.find((x) => x.id === assetId);
    if (!a?.voice) return;
    a.voice = { ...a.voice, provider: m.provider, clipMediaId: clip.id, videoMediaId: video.media.id };
    a.updatedAt = now();
  });
  return { clipMediaId: clip.id, videoMediaId: video.media.id, seconds: video.seconds };
}

/** Read one dialogue line of a shot in its speaker's voice and attach it. */
export async function generateLine(projectId: string, shotId: string, index: number, modelId?: string) {
  const lib = await getLibrary();
  let text = "";
  let voiceId: string | undefined;
  await updateProject(projectId, (p) => {
    const d = p.shots.find((s) => s.id === shotId)?.dialogue[index];
    if (!d) throw new BadRequest("Frase no encontrada");
    const a = lib.assets.find((x) => x.id === d.assetId);
    text = d.line;
    voiceId = a?.voice?.voiceId;
  });
  const { m, p } = pickModel(modelId);
  await assertCredits(m.provider, text);
  const speech = await p.speak({ model: m.id, text, voiceId });
  invalidateBalances();
  const media = await saveMedia(speech.bytes, speech.mime);
  await updateProject(projectId, (proj) => {
    const d = proj.shots.find((s) => s.id === shotId)?.dialogue[index];
    if (d) d.audioMediaId = media.id;
  });
  return { audioMediaId: media.id };
}

/**
 * A clip made elsewhere (e.g. the ElevenLabs web app with a designed voice)
 * becomes the character's reference clip; the voice video is built the same way.
 */
export async function attachVoiceClip(assetId: string, mediaId: string) {
  const media = await getMedia(mediaId);
  if (!media?.mime.startsWith("audio/")) throw new BadRequest("Sube un archivo de audio (mp3, wav…)");
  const lib = await getLibrary();
  const asset = lib.assets.find((a) => a.id === assetId);
  if (!asset || asset.kind !== "character") throw new BadRequest("Solo los personajes tienen voz");
  const video = await voiceVideo(mediaId);
  await updateLibrary((l) => {
    const a = l.assets.find((x) => x.id === assetId);
    if (!a) return;
    a.voice = { design: "", sample: "", ...a.voice, provider: "upload", clipMediaId: mediaId, videoMediaId: video.media.id };
    a.updatedAt = now();
  });
  return { clipMediaId: mediaId, videoMediaId: video.media.id, seconds: video.seconds };
}

/**
 * voicesheet stage 7: the two-panel speaking reference prompt, its attachments
 * (sheet as @image1, face lock as @image2, voice video as @video1) and length.
 * Nothing is spent here; the clip is generated by the user and attached back.
 */
export async function voiceSheetPrompt(assetId: string) {
  const lib = await getLibrary();
  const asset = lib.assets.find((a) => a.id === assetId);
  if (!asset || asset.kind !== "character") throw new BadRequest("Solo los personajes tienen voz");
  const v = asset.voice;
  if (!v?.clipMediaId || !v.videoMediaId) throw new BadRequest("Primero hace falta el clip de voz (y su vídeo sobre negro)");
  const clip = await getMedia(v.clipMediaId);
  if (!clip) throw new BadRequest("Clip de voz no encontrado");
  const seconds = Math.max(2, Math.ceil(await durationOf(mediaPath(clip))));
  const sheet = asset.refs.find((r) => r.role === "sheet");
  if (!sheet) throw new BadRequest("Primero hace falta la hoja del personaje (castkit)");
  const face = asset.refs.find((r) => r.role === "face");
  return {
    prompt: compileVoiceSheet(asset, seconds),
    seconds: Math.max(5, Math.min(15, seconds)),
    images: [sheet.mediaId, ...(face ? [face.mediaId] : [])],
    videos: [v.videoMediaId],
  };
}

/** Attach the generated speaking sheet: from now on it is the character's @video reference. */
export async function attachVoiceSheet(assetId: string, mediaId: string) {
  const media = await getMedia(mediaId);
  if (!media?.mime.startsWith("video/")) throw new BadRequest("La hoja de voz es un vídeo (mp4)");
  await updateLibrary((l) => {
    const a = l.assets.find((x) => x.id === assetId);
    if (!a || a.kind !== "character" || !a.voice) throw new BadRequest("El personaje no tiene voz todavía");
    a.voice = { ...a.voice, sheetVideoMediaId: mediaId };
    a.updatedAt = now();
  });
  return { sheetVideoMediaId: mediaId };
}

/** Attach a dialogue line's audio made elsewhere, in its speaker's voice. */
export async function attachLine(projectId: string, shotId: string, index: number, mediaId: string) {
  const media = await getMedia(mediaId);
  if (!media?.mime.startsWith("audio/")) throw new BadRequest("Sube un archivo de audio (mp3, wav…)");
  await updateProject(projectId, (p) => {
    const d = p.shots.find((s) => s.id === shotId)?.dialogue[index];
    if (!d) throw new BadRequest("Frase no encontrada");
    d.audioMediaId = mediaId;
  });
  return { audioMediaId: mediaId };
}
