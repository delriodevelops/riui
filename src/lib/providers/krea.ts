import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { secret } from "@/lib/settings/settings";
import { imageModel, pixelsFor, videoModel } from "./catalog";
import { ProviderError, retryAfterMs } from "./errors";
import { providerLimiter } from "./limits";
import type { GenerationProvider, ImageRequest, InputImage, JobState, SpeechRequest, SpeechResult, SubmitResult, VideoRequest, VoiceProvider } from "./types";

/**
 * Krea adapter (https://api.krea.ai). One endpoint per model:
 *   POST /generate/{image|video}/{provider}/{model} → job
 *   GET  /jobs/{id}                                 → status, result.urls[0]
 *   POST /assets (multipart "file")                 → image_url for inputs
 * Field names per model come from api.krea.ai/openapi.json (read 2026-12-18).
 */

const BASE = "https://api.krea.ai";
const key = () => secret("KREA_API_KEY");

async function api<T>(pathname: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  // GET polling and uploads are safe to retry on 5xx; POST generation jobs only on 429.
  const safe = method === "GET";
  return providerLimiter.run("krea", async () => {
    const res = await fetch(`${BASE}${pathname}`, {
      ...init,
      headers: { Authorization: `Bearer ${key()}`, ...(init.headers ?? {}) },
    });
    const text = await res.text();
    if (!res.ok) {
      let message = text;
      try {
        const body = JSON.parse(text);
        message = body?.error?.message ?? body?.message ?? text;
      } catch {}
      const hint = res.status === 402 ? " (sin saldo de API en Krea)" : res.status === 429 ? " (demasiados trabajos a la vez)" : "";
      throw new ProviderError(`Krea ${res.status}${hint}: ${String(message).slice(0, 400)}`, res.status, {
        retryAfterMs: retryAfterMs(res.headers.get("retry-after")),
      });
    }
    return (text ? JSON.parse(text) : {}) as T;
  }, safe);
}

async function upload(img: InputImage, uploaded: Record<string, string>): Promise<string> {
  if (img.remoteUrl) return img.remoteUrl;
  if (uploaded[img.mediaId]) return uploaded[img.mediaId];
  const bytes = await fs.readFile(img.path);
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type: img.mime }), path.basename(img.path));
  const res = await api<{ image_url: string }>("/assets", { method: "POST", body: form });
  uploaded[img.mediaId] = res.image_url;
  return res.image_url;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const kreaProvider: GenerationProvider = {
  id: "krea",
  label: "Krea",
  available: () => key().length > 0,

  async submitImage(req: ImageRequest): Promise<SubmitResult> {
    const model = imageModel(req.model);
    if (!model) throw new Error(`Modelo de imagen desconocido: ${req.model}`);
    const uploaded: Record<string, string> = {};
    const urls = [];
    for (const r of req.refs.slice(0, model.maxRefs)) urls.push(await upload(r, uploaded));

    const body: Record<string, unknown> = { prompt: req.prompt };
    if (model.size === "width+height") Object.assign(body, pixelsFor(req.aspect));
    else {
      body.aspect_ratio = model.aspects?.includes(req.aspect) ? req.aspect : "16:9";
      if (model.resolutions?.length) body.resolution = model.resolutions.includes("2K") ? "2K" : model.resolutions[0];
    }
    if (urls.length) {
      if (model.refsField === "image_urls") body.image_urls = urls;
      if (model.refsField === "style_images") body.style_images = urls.map((url) => ({ url, strength: 1 }));
    }
    if (model.supportsSeed && req.seed !== undefined) body.seed = req.seed;
    // Only forward a mask when the catalogue entry says this endpoint understands one.
    if (model.supportsMask && req.mask) body.mask = await upload(req.mask, uploaded);

    const job = await api<{ job_id: string }>(`/generate/image/${model.id}`, json(body));
    return { jobId: job.job_id, uploaded };
  },

  async submitVideo(req: VideoRequest): Promise<SubmitResult> {
    const model = videoModel(req.model);
    if (!model) throw new Error(`Modelo de vídeo desconocido: ${req.model}`);
    const uploaded: Record<string, string> = {};
    const duration = Math.min(model.maxDuration, Math.max(model.minDuration, Math.round(req.duration)));
    const body: Record<string, unknown> = {
      prompt: req.prompt,
      duration,
      aspect_ratio: model.aspects.includes(req.aspect) ? req.aspect : "16:9",
    };
    const resolution = req.draft && model.resolutions.includes("480p") ? "480p" : req.resolution;
    if (model.resolutions.includes(resolution)) body.resolution = resolution;
    if (req.draft && model.supportsDraft && model.id === "bytedance/seedance-2-5") body.draft = true;
    if (req.startFrame) body.start_image = await upload(req.startFrame, uploaded);
    if (req.endFrame && model.supportsEnd) body.end_image = await upload(req.endFrame, uploaded);
    if (req.refs.length && model.maxRefImages > 0) {
      const refs = [];
      for (const r of req.refs.slice(0, model.maxRefImages)) refs.push(await upload(r, uploaded));
      body.reference_images = refs;
    }
    if (req.refAudios.length && model.maxRefAudios > 0) {
      const list = [];
      for (const r of req.refAudios.slice(0, model.maxRefAudios)) list.push(await upload(r, uploaded));
      body.reference_audios = list;
    }
    if (req.refVideos.length && model.maxRefVideos > 0) {
      const list = [];
      for (const r of req.refVideos.slice(0, model.maxRefVideos)) list.push(await upload(r, uploaded));
      body.reference_videos = list;
    }
    if (model.supportsSeed && req.seed !== undefined) body.seed = req.seed;
    if (model.audioSwitch) body.generate_audio = req.audio;

    const job = await api<{ job_id: string }>(`/generate/video/${model.id}`, json(body));
    return { jobId: job.job_id, uploaded };
  },

  async poll(jobId: string): Promise<JobState> {
    const job = await api<{
      status: string;
      progress?: number;
      result?: { urls?: (string | { url: string })[] } | null;
      error?: { code: string; message?: string } | null;
    }>(`/jobs/${encodeURIComponent(jobId)}`);
    if (job.status === "completed") {
      const first = job.result?.urls?.[0];
      const url = typeof first === "string" ? first : first?.url;
      if (!url) return { status: "failed", error: "Krea terminó sin devolver archivo" };
      const mime = /\.(mp4|mov)(\?|$)/i.test(url) ? "video/mp4" : /\.webp(\?|$)/i.test(url) ? "image/webp" : /\.jpe?g(\?|$)/i.test(url) ? "image/jpeg" : "";
      return { status: "done", url, mime };
    }
    if (job.status === "failed") return { status: "failed", error: `${job.error?.code ?? "error"}: ${job.error?.message ?? ""}`.trim() };
    if (job.status === "cancelled") return { status: "cancelled", error: "Cancelado" };
    return { status: job.status === "processing" || job.status === "sampling" || job.status === "finalizing" ? "running" : "queued", progress: job.progress };
  },

  async cancel(jobId: string) {
    await api(`/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
  },
};

/**
 * ElevenLabs text-to-speech through Krea (POST /generate/audio/elevenlabs/tts).
 * It is a job like any other; we wait for it here because a line takes seconds.
 */
export const kreaVoice: VoiceProvider = {
  id: "krea",
  label: "ElevenLabs vía Krea",
  available: () => key().length > 0,
  async speak(req: SpeechRequest): Promise<SpeechResult> {
    const body: Record<string, unknown> = { prompt: req.text.slice(0, 2000), model_id: "eleven_v4" };
    if (req.voiceId) body.voice_id = req.voiceId;
    const job = await api<{ job_id: string }>("/generate/audio/elevenlabs/tts", json(body));
    const started = Date.now();
    while (Date.now() - started < 120_000) {
      await new Promise((r) => setTimeout(r, 2000));
      const state = await kreaProvider.poll(job.job_id);
      if (state.status === "done" && state.url) {
        const res = await fetch(state.url);
        if (!res.ok) throw new Error(`No se pudo descargar el audio (${res.status})`);
        return { bytes: Buffer.from(await res.arrayBuffer()), mime: res.headers.get("content-type")?.split(";")[0] || "audio/mpeg" };
      }
      if (state.status === "failed" || state.status === "cancelled") throw new Error(state.error);
    }
    throw new Error("Krea tardó más de 2 minutos en leer la frase");
  },
};
