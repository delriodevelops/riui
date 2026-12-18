import "server-only";
import path from "node:path";
import { promises as fs } from "node:fs";
import { startFrameOf, type AssetRef, type Generation, type RefRole } from "@/lib/domain/types";
import { estimateImageCost, estimateVideoCost, imageModel, videoModel } from "@/lib/providers/catalog";
import { getProvider } from "@/lib/providers/registry";
import type { InputImage } from "@/lib/providers/types";
import { blockingIssues, buildContext, compileShotImage, compileShotSetImage, compileShotVideo } from "@/lib/prompting";
import { compileSweep } from "@/lib/prompting/sweep";
import {
  BadRequest,
  DATA_DIR,
  getLibrary,
  getMedia,
  getProject,
  mediaPath,
  newId,
  now,
  saveMedia,
  updateLibrary,
  updateMedia,
  updateProject,
} from "@/lib/store/store";

/**
 * Orchestration: compile → upload inputs → submit → poll → save → attach.
 * Generations are recorded in data/generations.json with their target, so a
 * poll from any client can finish the job and attach the result.
 */

export type Target =
  | { type: "shot"; projectId: string; shotId: string; slot: "set" | "keyframe" | "video" }
  | { type: "asset"; assetId: string; role: RefRole; view?: string; light?: string };

interface Record_ {
  generation: Generation;
  target: Target;
}

const FILE = path.join(DATA_DIR, "generations.json");
async function readAll(): Promise<Record<string, Record_>> {
  try {
    return JSON.parse(await fs.readFile(FILE, "utf8"));
  } catch {
    return {};
  }
}
/** Every generation RIUI has launched (for what was spent and when). */
export async function allGenerations(): Promise<Generation[]> {
  return Object.values(await readAll()).map((r) => r.generation);
}

let chain: Promise<unknown> = Promise.resolve();
function writeRecord(id: string, rec: Record_ | null) {
  chain = chain.then(async () => {
    const all = await readAll();
    if (rec) all[id] = rec;
    else delete all[id];
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(FILE, JSON.stringify(all, null, 2));
  });
  return chain;
}

async function inputImage(mediaId: string, provider: string): Promise<InputImage> {
  const m = await getMedia(mediaId);
  if (!m) throw new BadRequest(`Falta la imagen ${mediaId}`);
  return { mediaId, path: mediaPath(m), mime: m.mime, remoteUrl: m.remote?.[provider] };
}

async function cacheUploads(provider: string, uploaded: Record<string, string>) {
  for (const [mediaId, url] of Object.entries(uploaded)) await updateMedia(mediaId, (m) => void (m.remote = { ...(m.remote ?? {}), [provider]: url }));
}

/* ---------- shots ---------- */

export async function startShotGeneration(input: {
  projectId: string;
  shotId: string;
  slot: "set" | "keyframe" | "video";
  model?: string;
  promptOverride?: string;
}): Promise<Generation> {
  const project = await getProject(input.projectId);
  if (!project) throw new BadRequest("Proyecto no encontrado");
  const shot = project.shots.find((s) => s.id === input.shotId);
  if (!shot) throw new BadRequest("Plano no encontrado");
  const lib = await getLibrary();
  const ctx = buildContext(project, lib.assets, shot);

  const isImage = input.slot !== "video";
  const compiled =
    input.slot === "set" ? compileShotSetImage(ctx, input.model) : isImage ? compileShotImage(ctx, input.model) : compileShotVideo(ctx, input.model);
  // The linter advises; only what the provider would reject anyway stops here (AGENTS.md §1, law 7).
  const blocking = blockingIssues(compiled.issues);
  if (!input.promptOverride && blocking.length) throw new BadRequest(blocking.map((i) => i.message).join(" "));
  const prompt = input.promptOverride?.trim() || compiled.prompt;

  const model = isImage ? imageModel(compiled.model) : videoModel(compiled.model);
  if (!model) throw new BadRequest(`Modelo desconocido: ${compiled.model}`);
  const provider = getProvider(model.provider);
  if (!provider.available()) throw new BadRequest(`${provider.label} no está configurado: añade su clave en Ajustes`);

  const refs = await Promise.all(compiled.refs.map((r) => inputImage(r.mediaId, provider.id)));
  const generation: Generation = {
    id: newId("gen"),
    kind: isImage ? "image" : "video",
    provider: provider.id,
    model: compiled.model,
    prompt,
    refs: compiled.refs.map((r) => r.mediaId),
    params: {},
    status: "queued",
    createdAt: now(),
  };

  let submitted;
  if (isImage) {
    submitted = await provider.submitImage({ model: compiled.model, prompt, refs, aspect: project.settings.aspect });
    generation.cost = estimateImageCost(imageModel(compiled.model)!);
  } else {
    const vm = videoModel(compiled.model)!;
    // Law 6 is the recommended path: without a keyframe the clip is built from references and text.
    const startId = startFrameOf(shot);
    const startFrame = startId ? await inputImage(startId, provider.id) : undefined;
    generation.startFrame = startId;
    generation.refs = [...generation.refs, ...compiled.refAudios, ...compiled.refVideos];
    generation.params = { duration: shot.duration, resolution: project.settings.videoResolution, draft: project.settings.draft };
    submitted = await provider.submitVideo({
      model: compiled.model,
      prompt,
      startFrame,
      refs,
      refAudios: await Promise.all(compiled.refAudios.map((id) => inputImage(id, provider.id))),
      refVideos: await Promise.all(compiled.refVideos.map((id) => inputImage(id, provider.id))),
      duration: shot.duration,
      aspect: project.settings.aspect,
      resolution: project.settings.videoResolution,
      draft: project.settings.draft,
      audio: true,
    });
    generation.cost = estimateVideoCost(vm, shot.duration);
  }
  generation.jobId = submitted.jobId;
  await cacheUploads(provider.id, submitted.uploaded);

  await updateProject(project.id, (p) => {
    const s = p.shots.find((x) => x.id === shot.id)!;
    if (input.slot === "set") s.set = generation;
    else if (isImage) {
      s.keyframe = generation;
      s.approved = false;
    } else s.video = generation;
  });
  await writeRecord(generation.id, { generation, target: { type: "shot", projectId: project.id, shotId: shot.id, slot: input.slot } });
  return generation;
}

/* ---------- asset references ---------- */

export async function startAssetGeneration(input: {
  assetId: string;
  role: RefRole;
  view?: string;
  model: string;
  prompt: string;
  refMediaIds: string[];
  aspect: string;
  light?: string;
}): Promise<Generation> {
  const model = imageModel(input.model);
  if (!model) throw new BadRequest(`Modelo desconocido: ${input.model}`);
  const provider = getProvider(model.provider);
  if (!provider.available()) throw new BadRequest(`${provider.label} no está configurado: añade su clave en Ajustes`);
  const refs = await Promise.all(input.refMediaIds.map((id) => inputImage(id, provider.id)));
  const submitted = await provider.submitImage({ model: model.id, prompt: input.prompt, refs, aspect: input.aspect });
  await cacheUploads(provider.id, submitted.uploaded);
  const generation: Generation = {
    id: newId("gen"),
    kind: "image",
    provider: provider.id,
    model: model.id,
    prompt: input.prompt,
    refs: input.refMediaIds,
    params: { role: input.role, aspect: input.aspect, assetId: input.assetId, ...(input.light ? { light: input.light } : {}) },
    status: "queued",
    jobId: submitted.jobId,
    cost: estimateImageCost(model),
    createdAt: now(),
  };
  await writeRecord(generation.id, { generation, target: { type: "asset", assetId: input.assetId, role: input.role, view: input.view, light: input.light || undefined } });
  return generation;
}

/* ---------- location sweep (360°) ---------- */

/**
 * One continuous 360° pan of an empty location, starting on its master plate
 * (production bible §9). The clip is stored on the asset as its "sweep"
 * reference; angle plates are taken from it in ./sweep.ts.
 */
export async function startSweepGeneration(input: { assetId: string; projectId?: string; model?: string; prompt?: string }): Promise<Generation> {
  const lib = await getLibrary();
  const asset = lib.assets.find((a) => a.id === input.assetId);
  if (!asset || asset.kind !== "location") throw new BadRequest("Solo las localizaciones tienen barrido 360°");
  const project = input.projectId ? await getProject(input.projectId) : null;
  const vm = videoModel(input.model ?? project?.settings.videoModel ?? "");
  if (!vm) throw new BadRequest(`Modelo de vídeo desconocido: ${input.model ?? ""}`);
  const compiled = compileSweep(asset, vm, project?.bible);
  const provider = getProvider(vm.provider);
  if (!provider.available()) throw new BadRequest(`${provider.label} no está configurado: añade su clave en Ajustes`);
  const prompt = input.prompt?.trim() || compiled.prompt;
  const startFrame = compiled.startFrame ? await inputImage(compiled.startFrame, provider.id) : undefined;
  const aspect = project?.settings.aspect ?? "16:9";
  const resolution = project?.settings.videoResolution ?? vm.resolutions[0];
  const submitted = await provider.submitVideo({
    model: vm.id,
    prompt,
    startFrame,
    refs: [],
    refAudios: [],
    refVideos: [],
    duration: compiled.duration,
    aspect,
    resolution,
    draft: project?.settings.draft ?? false,
    audio: false,
  });
  await cacheUploads(provider.id, submitted.uploaded);
  const generation: Generation = {
    id: newId("gen"),
    kind: "video",
    provider: provider.id,
    model: vm.id,
    prompt,
    refs: [],
    startFrame: compiled.startFrame,
    params: { role: "sweep", assetId: asset.id, duration: compiled.duration, resolution },
    status: "queued",
    jobId: submitted.jobId,
    cost: estimateVideoCost(vm, compiled.duration),
    createdAt: now(),
  };
  await writeRecord(generation.id, { generation, target: { type: "asset", assetId: asset.id, role: "sweep", view: "360" } });
  return generation;
}

/* ---------- polling ---------- */

export async function pollGeneration(id: string): Promise<Generation> {
  const rec = (await readAll())[id];
  if (!rec) throw new BadRequest("Generación no encontrada");
  const g = rec.generation;
  if (g.status === "done" || g.status === "failed" || g.status === "cancelled" || !g.jobId) return g;

  const state = await getProvider(g.provider).poll(g.jobId);
  if (state.status === "queued" || state.status === "running") {
    g.status = state.status;
    g.progress = state.progress;
  } else if (state.status === "done") {
    let bytes = state.bytes;
    let mime = state.mime;
    if (!bytes && state.url) {
      const res = await fetch(state.url);
      if (!res.ok) throw new Error(`No se pudo descargar el resultado (${res.status})`);
      bytes = Buffer.from(await res.arrayBuffer());
      mime = mime || res.headers.get("content-type")?.split(";")[0] || (g.kind === "video" ? "video/mp4" : "image/png");
    }
    const media = await saveMedia(bytes!, mime || (g.kind === "video" ? "video/mp4" : "image/png"));
    g.status = "done";
    g.mediaId = media.id;
    g.finishedAt = now();
  } else if (state.status === "failed" || state.status === "cancelled") {
    g.status = state.status;
    g.error = state.error;
    g.finishedAt = now();
  }

  await writeRecord(id, rec);
  await attach(rec);
  return g;
}

async function attach({ generation: g, target }: Record_) {
  if (target.type === "shot") {
    await updateProject(target.projectId, (p) => {
      const s = p.shots.find((x) => x.id === target.shotId);
      if (!s) return;
      if (target.slot === "set") {
        if (s.set?.id === g.id) s.set = { ...g };
        return;
      }
      const current = target.slot === "keyframe" ? s.keyframe : s.video;
      if (current?.id === g.id) {
        if (target.slot === "keyframe") s.keyframe = { ...g };
        else s.video = { ...g };
      }
      if (g.status === "done") {
        const versions = target.slot === "keyframe" ? s.keyframeVersions : s.videoVersions;
        if (!versions.some((v) => v.id === g.id)) versions.unshift({ ...g });
      }
    });
  } else if (g.status === "done" && g.mediaId) {
    await updateLibrary((lib) => {
      const a = lib.assets.find((x) => x.id === target.assetId);
      if (!a) return;
      const ref: AssetRef = { role: target.role, mediaId: g.mediaId!, view: target.view, ...(target.light ? { light: target.light } : {}) };
      const same = (r: AssetRef) => r.role === target.role && (r.view ?? "") === (target.view ?? "") && (r.light ?? "").toLowerCase() === (target.light ?? "").toLowerCase();
      a.refs = [ref, ...a.refs.filter((r) => !same(r))];
      a.updatedAt = now();
    });
  }
}

/** Pick a previous version as the current one. */
export async function useVersion(projectId: string, shotId: string, slot: "keyframe" | "video", generationId: string) {
  return updateProject(projectId, (p) => {
    const s = p.shots.find((x) => x.id === shotId);
    if (!s) throw new BadRequest("Plano no encontrado");
    const versions = slot === "keyframe" ? s.keyframeVersions : s.videoVersions;
    const v = versions.find((x) => x.id === generationId);
    if (!v) throw new BadRequest("Versión no encontrada");
    if (slot === "keyframe") {
      s.keyframe = { ...v };
      s.approved = false;
    } else s.video = { ...v };
  });
}

/** Attach an uploaded file as a shot's keyframe or video (manual generation elsewhere). */
export async function attachUpload(projectId: string, shotId: string, slot: "set" | "keyframe" | "video", mediaId: string, note = "subida manual") {
  const kind = slot === "video" ? "video" : "image";
  const media = await getMedia(mediaId);
  if (media?.type !== kind) throw new BadRequest(kind === "video" ? "El clip requiere un vídeo" : "El plano requiere una imagen");
  const g: Generation = {
    id: newId("gen"),
    kind,
    provider: "upload",
    model: note,
    prompt: "",
    refs: [],
    params: {},
    status: "done",
    mediaId,
    cost: null,
    createdAt: now(),
    finishedAt: now(),
  };
  return updateProject(projectId, (p) => {
    const s = p.shots.find((x) => x.id === shotId);
    if (!s) throw new BadRequest("Plano no encontrado");
    if (slot === "set") {
      s.set = g;
    } else if (slot === "keyframe") {
      s.keyframe = g;
      s.keyframeVersions.unshift(g);
      s.approved = false;
    } else {
      s.video = g;
      s.videoVersions.unshift(g);
    }
  });
}
