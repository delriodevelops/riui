import "server-only";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { setKeyframeApproval, type AssetRef, type Generation, type RefRole, type ShotRepair } from "@/lib/domain/types";
import { estimateImageCost, estimateVideoCost, imageModel, videoModel } from "@/lib/providers/catalog";
import { getProvider } from "@/lib/providers/registry";
import type { InputImage } from "@/lib/providers/types";
import { blockingIssues, buildContext, compileShotImage, compileShotRepair, compileShotSetImage, compileShotVideo, recommendShotImage } from "@/lib/prompting";
import { dependenciesFor } from "@/lib/prompting/dependencies";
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
  | { type: "asset"; assetId: string; role: RefRole; view?: string; light?: string; onlyMissing?: boolean; variant?: { projectId: string; id: string } };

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
  const write = async () => {
    const all = await readAll();
    if (rec) all[id] = rec;
    else delete all[id];
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(FILE, JSON.stringify(all, null, 2));
  };
  chain = chain.then(write, write);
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

interface ShotRequest {
  projectId: string;
  shotId: string;
  slot: "set" | "keyframe" | "video";
  model?: string;
  promptOverride?: string;
  repair?: ShotRepair;
}

export interface ShotQuote {
  quoteId: string;
  shotId: string;
  title: string;
  model: string;
  modelLabel: string;
  provider: string;
  cost: number | null;
  prompt: string;
  refs: { mediaId: string; scope: string }[];
  startFrame?: string;
  refAudios: string[];
  refVideos: string[];
  issues: ReturnType<typeof compileShotImage>["issues"];
}

async function prepareShot(input: ShotRequest) {
  const [project, lib] = await Promise.all([getProject(input.projectId), getLibrary()]);
  if (!project) throw new BadRequest("Proyecto no encontrado");
  const shot = project.shots.find((s) => s.id === input.shotId);
  if (!shot) throw new BadRequest("Plano no encontrado");
  const ctx = buildContext(project, lib.assets, shot);
  const isImage = input.slot !== "video";
  const chosen = input.model ?? (input.slot === "video" ? undefined : recommendShotImage(ctx, input.slot).model.id);
  const baseline = input.slot === "set" ? compileShotSetImage(ctx, chosen) : isImage ? compileShotImage(ctx, chosen) : compileShotVideo(ctx, chosen);
  if (input.repair && (input.slot !== "keyframe" || input.promptOverride)) throw new BadRequest("El retoque requiere un fotograma y su prompt compilado.");
  if (input.repair && shot.keyframe?.id !== input.repair.generationId) throw new BadRequest("Cambió el fotograma activo. Revisa la toma antes de preparar el retoque.");
  const compiled = input.repair ? compileShotRepair(ctx, input.repair, baseline.model) : baseline;
  const model = isImage ? imageModel(compiled.model) : videoModel(compiled.model);
  if (!model) throw new BadRequest("Modelo desconocido: " + compiled.model);
  const provider = getProvider(model.provider);
  const prompt = input.promptOverride?.trim() || compiled.prompt;
  const blocking = blockingIssues(compiled.issues).filter((issue) => issue.rule !== "prompt-limit" || !input.promptOverride?.trim());
  const video = isImage ? undefined : videoModel(compiled.model);
  const { aspect, videoResolution: resolution, draft } = project.settings;
  const cost = video ? estimateVideoCost(video, shot.duration) : estimateImageCost(imageModel(compiled.model)!);
  const params = video ? { aspect, duration: shot.duration, resolution, draft } : { aspect };
  if (blocking.length) throw new BadRequest(blocking.map((issue) => issue.message).join(" "));
  if (video?.promptLimit && input.promptOverride?.trim()) {
    const tags = prompt.match(/@image[0-9]+/g)?.length ?? 0;
    if (prompt.length + tags * (video.tagCost ?? 0) > video.promptLimit) {
      throw new BadRequest("El prompt supera el límite del modelo.");
    }
  }
  if (!provider.available()) throw new BadRequest(provider.label + " no está configurado: añade su clave en Ajustes");
  const snapshot = ctx.continuity;
  // Include creative data as well as the concrete request. A manual override can
  // otherwise hide a change to the storyboard or the reference authorities.
  const fingerprint = createHash("sha256").update(JSON.stringify({
    slot: input.slot, series: shot.cuts, brief: shot.description, action: shot.action, camera: shot.camera,
    lens: shot.lens, snapshot, params, compiled, prompt, provider: provider.id, cost,
  })).digest("hex");
  return { project, shot, isImage, compiled, model, provider, prompt, cost, params, fingerprint, snapshot,
    dependencies: dependenciesFor(ctx, input.slot, baseline),
    sourcePrompt: baseline.prompt,
  };
}

interface PendingShotQuote { input: ShotRequest; fingerprint: string; expires: number }
const globalQuotes = globalThis as typeof globalThis & { riuiShotQuotes?: Map<string, PendingShotQuote> };
const shotQuotes = (globalQuotes.riuiShotQuotes ??= new Map());
const SHOT_QUOTE_TTL = 15 * 60 * 1000;

export async function quoteShot(input: ShotRequest): Promise<ShotQuote> {
  const ready = await prepareShot(input);
  const time = Date.now();
  for (const [id, quote] of shotQuotes) if (quote.expires <= time) shotQuotes.delete(id);
  const quoteId = "qs_" + randomUUID();
  shotQuotes.set(quoteId, { input: { ...input }, fingerprint: ready.fingerprint, expires: time + SHOT_QUOTE_TTL });
  return {
    quoteId, shotId: input.shotId, title: ready.shot.title, model: ready.model.id, modelLabel: ready.model.label,
    provider: ready.provider.label, cost: ready.cost, prompt: ready.prompt, refs: ready.compiled.refs,
    startFrame: ready.compiled.startFrame, refAudios: ready.compiled.refAudios, refVideos: ready.compiled.refVideos,
    issues: ready.compiled.issues,
  };
}

export async function confirmShotQuote(quoteId: string, scope?: Pick<ShotRequest, "projectId" | "shotId">): Promise<Generation> {
  const quote = shotQuotes.get(quoteId);
  if (!quote || quote.expires <= Date.now() ||
    (scope && (scope.projectId !== quote.input.projectId || scope.shotId !== quote.input.shotId))) {
    throw new BadRequest("Cotización caducada o desconocida. Vuelve a preparar la generación.");
  }
  shotQuotes.delete(quoteId);
  const ready = await prepareShot(quote.input);
  if (ready.fingerprint !== quote.fingerprint) throw new BadRequest("El plano, sus referencias o el coste cambiaron. Vuelve a preparar la generación.");
  return submitShot(quote.input, ready);
}

async function submitShot(input: ShotRequest, ready: Awaited<ReturnType<typeof prepareShot>>): Promise<Generation> {
  const { project, shot, compiled, provider, prompt, isImage } = ready;
  const refs = await Promise.all(compiled.refs.map((r) => inputImage(r.mediaId, provider.id)));
  const generation: Generation = {
    id: newId("gen"),
    kind: isImage ? "image" : "video",
    provider: provider.id,
    model: compiled.model,
    prompt,
    refs: compiled.refs.map((r) => r.mediaId),
    params: {
      ...ready.params,
      projectId: project.id,
      shotId: shot.id,
      fingerprint: ready.fingerprint,
      continuity: ready.snapshot,
      dependencies: ready.dependencies,
      // The manifest travels with the generation so its prompt and attached
      // references can be explained later even after the project data changes.
      trace: ready.compiled.trace,
      ...(prompt !== ready.sourcePrompt ? { sourcePrompt: ready.sourcePrompt } : {}),
      ...(input.repair ? { repair: input.repair } : {}),
    },
    cost: ready.cost,
    status: "queued",
    createdAt: now(),
  };

  let submitted;
  if (isImage) {
    submitted = await provider.submitImage({ model: compiled.model, prompt, refs, aspect: project.settings.aspect });
  } else {
    // Law 6 is the recommended path: without a keyframe the clip is built from references and text.
    const startId = compiled.startFrame;
    const startFrame = startId ? await inputImage(startId, provider.id) : undefined;
    generation.startFrame = startId;
    generation.refs = [...generation.refs, ...compiled.refAudios, ...compiled.refVideos];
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
  }
  generation.jobId = submitted.jobId;
  await writeRecord(generation.id, { generation, target: { type: "shot", projectId: project.id, shotId: shot.id, slot: input.slot } });
  await cacheUploads(provider.id, submitted.uploaded).catch(() => undefined);

  await updateProject(project.id, (p) => {
    const s = p.shots.find((x) => x.id === shot.id)!;
    if (input.slot === "set") {
      if (s.set?.status === "done") s.setCandidate = generation;
      else {
        s.set = generation;
        s.setApproved = false;
      }
    }
    else if (isImage) {
      if (s.approved && s.keyframe?.status === "done") s.keyframeCandidate = generation;
      else {
        s.keyframe = generation;
        s.approved = false;
      }
    } else if (s.video?.status === "done") s.videoCandidate = generation;
    else s.video = generation;
  });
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
  onlyMissing?: boolean;
  variant?: { projectId: string; id: string };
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
    params: { role: input.role, aspect: input.aspect, assetId: input.assetId, variantId: input.variant?.id, ...(input.light ? { light: input.light } : {}) },
    status: "queued",
    jobId: submitted.jobId,
    cost: estimateImageCost(model),
    createdAt: now(),
  };
  await writeRecord(generation.id, { generation, target: { type: "asset", assetId: input.assetId, role: input.role, view: input.view, light: input.light || undefined, onlyMissing: input.onlyMissing, variant: input.variant } });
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

const polls = new Map<string, Promise<Generation>>();

export function pollGeneration(id: string): Promise<Generation> {
  const pending = polls.get(id);
  if (pending) return pending;
  const task = pollOnce(id).finally(() => polls.delete(id));
  polls.set(id, task);
  return task;
}

async function pollOnce(id: string): Promise<Generation> {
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
      const slot = target.slot;
      const candidate = slot === "set" ? "setCandidate" : slot === "keyframe" ? "keyframeCandidate" : "videoCandidate";
      if (s[slot]?.id === g.id) s[slot] = { ...g };
      if (s[candidate]?.id === g.id) s[candidate] = { ...g };
      if (g.status === "done") {
        const versions = slot === "set" ? (s.setVersions ??= []) : slot === "keyframe" ? s.keyframeVersions : s.videoVersions;
        const current = s[slot];
        if (current?.status === "done" && current.id !== g.id && !versions.some((entry) => entry.id === current.id)) versions.push(current);
        if (!versions.some((entry) => entry.id === g.id)) versions.unshift({ ...g });
      }
    });
  } else if (g.status === "done" && g.mediaId && target.variant) {
    const location = target.variant;
    await updateProject(location.projectId, (project) => {
      const variant = project.visualVariants?.find((entry) => entry.id === location.id && entry.assetId === target.assetId);
      if (variant && !variant.mediaId) {
        variant.mediaId = g.mediaId;
        variant.generationId = g.id;
      }
    });
  } else if (g.status === "done" && g.mediaId) {
    await updateLibrary((lib) => {
      const a = lib.assets.find((x) => x.id === target.assetId);
      if (!a) return;
      const ref: AssetRef = { role: target.role, mediaId: g.mediaId!, view: target.view, ...(target.light ? { light: target.light } : {}) };
      const same = (r: AssetRef) => r.role === target.role && (r.view ?? "") === (target.view ?? "") && (r.light ?? "").toLowerCase() === (target.light ?? "").toLowerCase();
      if (target.onlyMissing && a.refs.some((r) => r.role === ref.role && !r.light)) return;
      a.refs = [ref, ...a.refs.filter((r) => !same(r))];
      a.updatedAt = now();
    });
  }
}

/** Pick a previous version as the current one. */
export async function useVersion(projectId: string, shotId: string, slot: "set" | "keyframe" | "video", generationId: string) {
  return updateProject(projectId, (p) => {
    const s = p.shots.find((x) => x.id === shotId);
    if (!s) throw new BadRequest("Plano no encontrado");
    const versions = slot === "set" ? s.setVersions ?? [] : slot === "keyframe" ? s.keyframeVersions : s.videoVersions;
    const v = versions.find((x) => x.id === generationId);
    if (!v) throw new BadRequest("Versión no encontrada");
    if (slot === "keyframe") {
      if (s.keyframe?.id !== v.id) {
        if (s.approved) setKeyframeApproval(s, true);
        s.keyframe = { ...v };
        s.approved = s.approvedKeyframes?.includes(v.id) ?? false;
      }
      if (s.keyframeCandidate?.id === v.id) delete s.keyframeCandidate;
    } else if (slot === "set") {
      if (s.set?.id !== v.id) {
        if (s.set?.status === "done" && s.setApproved !== false) s.approvedSets = [...new Set([...(s.approvedSets ?? []), s.set.id])];
        s.set = { ...v };
        s.setApproved = s.approvedSets?.includes(v.id) ?? false;
      }
      if (s.setCandidate?.id === v.id) delete s.setCandidate;
    } else {
      s.video = { ...v };
      if (s.videoCandidate?.id === v.id) delete s.videoCandidate;
    }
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
      const versions = (s.setVersions ??= []);
      if (s.set?.status === "done" && !versions.some((entry) => entry.id === s.set?.id)) versions.push(s.set);
      if (s.set?.status === "done" && s.setApproved !== false) s.approvedSets = [...new Set([...(s.approvedSets ?? []), s.set.id])];
      s.set = g;
      versions.unshift(g);
      s.setApproved = false;
    } else if (slot === "keyframe") {
      if (s.approved) setKeyframeApproval(s, true);
      s.keyframe = g;
      s.keyframeVersions.unshift(g);
      s.approved = false;
    } else {
      s.video = g;
      s.videoVersions.unshift(g);
    }
  });
}
