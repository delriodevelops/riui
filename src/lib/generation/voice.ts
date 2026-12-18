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
