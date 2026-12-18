import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { startFrameOf, type RefRole } from "@/lib/domain/types";
import { pollGeneration, startAssetGeneration, startShotGeneration, startSweepGeneration } from "@/lib/generation/service";
import { compileSweep } from "@/lib/prompting/sweep";
import { generateCharacterVoice, generateLine, pickModel } from "@/lib/generation/voice";
import { blockingIssues, buildContext, compileShotImage, compileShotSetImage, compileShotVideo } from "@/lib/prompting";
import { compileAssetRef } from "@/lib/prompting/assets";
import { budgetWarning } from "@/lib/generation/budget";
import { estimateImageCost, estimateVideoCost, imageModel, IMAGE_MODELS, videoModel } from "@/lib/providers/catalog";
import { getProvider } from "@/lib/providers/registry";
import { getLibrary, getProject } from "@/lib/store/store";
import { resolveIds } from "@/lib/assistant/assistant";

/**
 * Generation over MCP, without breaking law 5 (never spend without
 * confirmation). Two steps:
 *   1. quote_generation compiles the prompt with RIUI's engine (law 2), lints
 *      it and prices it. Nothing is spent. It returns a quote id.
 *   2. generate takes that quote id. It refuses if the quote expired or if the
 *      project changed since (the prompt would no longer be the one shown).
 * The client must show the user the prompt and the cost and only call
 * generate after an explicit yes; MCP clients also ask the user to approve
 * each tool call, which is the click the law asks for.
 */

const ROLES = ["face", "outfit", "sheet", "plate", "reverse", "object", "style"] as const;

export const QuoteInput = z.object({
  projectId: z.string(),
  target: z.enum(["set", "keyframe", "video", "asset_ref", "sweep", "voice", "line"]),
  shotId: z.string().optional(),
  assetId: z.string().optional(),
  role: z.enum(ROLES).optional(),
  /** For a location plate or reverse: the bible light state of this variant (an edit of the base plate). */
  light: z.string().optional(),
  index: z.number().int().min(0).optional(),
  model: z.string().optional(),
  prompt: z.string().optional(),
});
type QuoteInput = z.infer<typeof QuoteInput>;

interface Quote {
  id: string;
  input: QuoteInput;
  /** The exact prompt shown; generate refuses if a recompile gives another one. */
  prompt: string;
  model: string;
  cost: number | null;
  expires: number;
}

const TTL_MS = 15 * 60 * 1000;
// Survives hot reloads in dev.
const g = globalThis as unknown as { __riuiQuotes?: Map<string, Quote> };
const quotes = (g.__riuiQuotes ??= new Map());

const money = (usd: number | null) => (usd === null ? "price not published by the provider" : usd === 0 ? "free" : `~$${usd.toFixed(usd < 1 ? 3 : 2)}`);

interface Priced {
  what: string;
  model: string;
  provider: string;
  providerReady: boolean;
  cost: number | null;
  prompt: string;
  refs: number;
  issues: { severity: string; message: string }[];
  blocking: string[];
}

/** Compile and price one generation. Pure read: nothing is spent or saved. */
async function price(input: QuoteInput): Promise<Priced> {
  const project = await getProject(input.projectId);
  if (!project) throw new Error("Proyecto no encontrado");
  const lib = await getLibrary();
  const findShot = () => {
    const shot = project.shots.find((s) => s.id === input.shotId);
    if (!shot) throw new Error("Falta shotId (o @slug del plano) válido");
    return shot;
  };
  const findAsset = () => {
    const asset = lib.assets.find((a) => a.id === input.assetId);
    if (!asset) throw new Error("Falta assetId (o @slug) válido");
    return asset;
  };

  if (input.target === "set") {
    const shot = findShot();
    const c = compileShotSetImage(buildContext(project, lib.assets, shot), input.model);
    const m = imageModel(c.model);
    if (!m) throw new Error(`Modelo desconocido: ${c.model}. Usa list_models.`);
    const provider = getProvider(m.provider);
    return {
      what: `Empty set of shot @${shot.slug} (its camera, nobody in it) with ${m.label}. Once approved, the keyframe adds the cast to it.`,
      model: c.model,
      provider: provider.label,
      providerReady: provider.available(),
      cost: estimateImageCost(m),
      prompt: input.prompt?.trim() || c.prompt,
      refs: c.refs.length,
      issues: c.issues.map((i) => ({ severity: i.severity, message: i.message })),
      blocking: [],
    };
  }

  if (input.target === "keyframe" || input.target === "video") {
    const shot = findShot();
    const ctx = buildContext(project, lib.assets, shot);
    const image = input.target === "keyframe";
    const c = image ? compileShotImage(ctx, input.model) : compileShotVideo(ctx, input.model);
    const m = image ? imageModel(c.model) : videoModel(c.model);
    if (!m) throw new Error(`Modelo desconocido: ${c.model}. Usa list_models.`);
    const provider = getProvider(m.provider);
    const cost = image ? estimateImageCost(imageModel(c.model)!) : estimateVideoCost(videoModel(c.model)!, shot.duration);
    return {
      what: `${image ? "Keyframe" : `Video (${shot.duration}s${startFrameOf(shot) ? ", from the keyframe" : ", WITHOUT a start frame, from references and text only: law 6 recommends approving a keyframe first"})`} of shot @${shot.slug} with ${m.label}`,
      model: c.model,
      provider: provider.label,
      providerReady: provider.available(),
      cost,
      prompt: input.prompt?.trim() || c.prompt,
      refs: c.refs.length,
      issues: c.issues.map((i) => ({ severity: i.severity, message: i.message })),
      blocking: input.prompt?.trim() ? [] : blockingIssues(c.issues).map((i) => i.message),
    };
  }

  if (input.target === "asset_ref") {
    const asset = findAsset();
    const role = (input.role ?? (asset.kind === "character" ? "face" : asset.kind === "location" ? "plate" : asset.kind === "prop" ? "object" : "style")) as RefRole;
    const c = compileAssetRef(asset, role, project.bible, input.light, undefined, lib.assets.filter((a) => a.id !== asset.id && project.assetIds.includes(a.id)));
    const modelId = input.model ?? project.settings.imageModel ?? IMAGE_MODELS[0].id;
    const m = imageModel(modelId);
    if (!m) throw new Error(`Modelo de imagen desconocido: ${modelId}. Usa list_models.`);
    const provider = getProvider(m.provider);
    input.role = role as QuoteInput["role"];
    input.model = m.id;
    return {
      what: `Reference image "${role}"${input.light ? ` (light: ${input.light}, an edit of the base plate)` : ""} for @${asset.slug} with ${m.label}`,
      model: m.id,
      provider: provider.label,
      providerReady: provider.available(),
      cost: estimateImageCost(m),
      prompt: input.prompt?.trim() || c.prompt,
      refs: c.refs.length,
      issues: c.issues.map((i) => ({ severity: i.severity, message: i.message })),
      blocking: [],
    };
  }

  if (input.target === "sweep") {
    const asset = findAsset();
    if (asset.kind !== "location") throw new Error("Solo las localizaciones tienen barrido 360°");
    const vm = videoModel(input.model ?? project.settings.videoModel);
    if (!vm) throw new Error(`Modelo de vídeo desconocido: ${input.model}. Usa list_models.`);
    const c = compileSweep(asset, vm, project.bible);
    const provider = getProvider(vm.provider);
    input.model = vm.id;
    return {
      what: `360° sweep of @${asset.slug} (${c.duration}s, ${c.startFrame ? "starting on its master plate" : "WITHOUT a plate: generate the plate first"}) with ${vm.label}. Then take_sweep_angles extracts 8 angle plates for free.`,
      model: vm.id,
      provider: provider.label,
      providerReady: provider.available(),
      cost: estimateVideoCost(vm, c.duration),
      prompt: input.prompt?.trim() || c.prompt,
      refs: c.startFrame ? 1 : 0,
      issues: c.issues.map((i) => ({ severity: i.severity, message: i.message })),
      blocking: [],
    };
  }

  // Voice: character reference clip (voicesheet) or one dialogue line.
  let text = "";
  let what = "";
  if (input.target === "voice") {
    const asset = findAsset();
    if (asset.kind !== "character") throw new Error("Solo los personajes tienen voz");
    text = asset.voice?.sample.trim() ?? "";
    if (!text) throw new Error("El personaje no tiene frase de muestra: usa set_voice primero (skill voicesheet).");
    what = `Voice reference clip for @${asset.slug} (voicesheet) and its voice video`;
  } else {
    const shot = findShot();
    const d = shot.dialogue[input.index ?? 0];
    if (!d) throw new Error("Frase no encontrada: index cuenta desde 0");
    text = d.line;
    what = `Dialogue line ${input.index ?? 0} of shot @${shot.slug}`;
  }
  let model = input.model ?? "";
  let providerLabel = "";
  let ready = false;
  try {
    const { m, p } = pickModel(input.model);
    model = m.id;
    providerLabel = p.label;
    ready = true;
  } catch (e) {
    providerLabel = (e as Error).message;
  }
  input.model = model || undefined;
  return { what, model, provider: providerLabel, providerReady: ready, cost: null, prompt: text, refs: 0, issues: [], blocking: [] };
}

export async function quoteGeneration(raw: Record<string, unknown>) {
  const projectId = z.string().parse(raw.projectId);
  const input = QuoteInput.parse(await resolveIds(projectId, raw));
  const p = await price(input);
  const canGenerate = p.providerReady && !p.blocking.length;
  const providerId = (imageModel(p.model) ?? videoModel(p.model))?.provider;
  const budget = providerId ? await budgetWarning(providerId, p.cost) : null;
  const id = canGenerate ? `q_${randomBytes(6).toString("hex")}` : null;
  if (id) {
    for (const [k, q] of quotes) if (q.expires < Date.now()) quotes.delete(k);
    quotes.set(id, { id, input, prompt: p.prompt, model: p.model, cost: p.cost, expires: Date.now() + TTL_MS });
  }
  return {
    quoteId: id,
    what: p.what,
    model: p.model,
    provider: p.provider,
    estimatedCost: money(p.cost),
    estimatedCostUSD: p.cost,
    prompt: p.prompt,
    referenceImages: p.refs,
    lint: p.issues,
    ...(budget ? { budgetWarning: `${budget} The provider will refuse it with «no balance»: tell the user before asking.` } : {}),
    ...(p.blocking.length ? { blocked: p.blocking } : {}),
    ...(!p.providerReady ? { blocked: [`${p.provider}: no configurado. El usuario añade la clave en http://localhost:3210/ajustes`] } : {}),
    next: id
      ? `Nothing has been spent. Show the user what will be generated, the prompt and the estimated cost (${money(p.cost)}) and ask. Only after an explicit yes, call generate with quoteId "${id}" (valid 15 minutes). Fix lint warnings first if the user wants.`
      : "Cannot generate yet: fix what is listed in blocked.",
  };
}

export async function generate(raw: unknown) {
  const { quoteId } = z.object({ quoteId: z.string() }).parse(raw);
  const q = quotes.get(quoteId);
  if (!q || q.expires < Date.now()) {
    quotes.delete(quoteId);
    throw new Error("Cotización caducada o desconocida. Llama a quote_generation otra vez y enséñale el coste al usuario.");
  }
  // The project may have changed since the user saw the quote.
  const now = await price({ ...q.input });
  if (now.prompt !== q.prompt || now.model !== q.model || now.cost !== q.cost)
    throw new Error("El plano o el asset ha cambiado desde la cotización: el prompt o el coste ya no son los que vio el usuario. Cotiza otra vez.");
  quotes.delete(quoteId); // one quote, one generation
  const i = q.input;
  const url = (path: string) => `http://localhost:3210${path}`;

  if (i.target === "set" || i.target === "keyframe" || i.target === "video") {
    const gen = await startShotGeneration({ projectId: i.projectId, shotId: i.shotId!, slot: i.target, model: i.model, promptOverride: i.prompt });
    return { generationId: gen.id, status: gen.status, estimatedCost: money(gen.cost ?? null), next: "Call generation_status with generationId until it is done (images take ~10–60 s, video minutes).", open: url(`/p/${i.projectId}/storyboard?shot=${i.shotId}`) };
  }
  if (i.target === "asset_ref") {
    const lib = await getLibrary();
    const asset = lib.assets.find((a) => a.id === i.assetId)!;
    const project = await getProject(i.projectId);
    const c = compileAssetRef(asset, i.role as RefRole, project?.bible, i.light, undefined, lib.assets.filter((a) => a.id !== asset.id && (!project || project.assetIds.includes(a.id))));
    const gen = await startAssetGeneration({
      assetId: asset.id,
      role: i.role as RefRole,
      model: i.model!,
      prompt: i.prompt?.trim() || c.prompt,
      refMediaIds: c.refs,
      aspect: c.aspect,
      view: i.role === "reverse" ? "reverse" : i.role === "plate" ? "master" : undefined,
      light: i.light,
    });
    return { generationId: gen.id, status: gen.status, estimatedCost: money(gen.cost ?? null), next: "Call generation_status with generationId until it is done.", open: url(`/p/${i.projectId}/assets?asset=${asset.id}`) };
  }
  if (i.target === "sweep") {
    const gen = await startSweepGeneration({ assetId: i.assetId!, projectId: i.projectId, model: i.model, prompt: i.prompt });
    return { generationId: gen.id, status: gen.status, estimatedCost: money(gen.cost ?? null), next: "Call generation_status until done, then take_sweep_angles.", open: url(`/p/${i.projectId}/assets?asset=${i.assetId}`) };
  }
  if (i.target === "voice") {
    const r = await generateCharacterVoice(i.assetId!, i.model);
    return { done: true, ...r, clip: url(`/api/media/${r.clipMediaId}`), voiceVideo: url(`/api/media/${r.videoMediaId}`) };
  }
  const r = await generateLine(i.projectId, i.shotId!, i.index ?? 0, i.model);
  return { done: true, ...r, audio: url(`/api/media/${r.audioMediaId}`) };
}

export async function generationStatus(raw: unknown) {
  const { generationId } = z.object({ generationId: z.string() }).parse(raw);
  const gen = await pollGeneration(generationId);
  return {
    generationId: gen.id,
    status: gen.status,
    progress: gen.progress,
    error: gen.error,
    ...(gen.mediaId ? { mediaId: gen.mediaId, url: `http://localhost:3210/api/media/${gen.mediaId}` } : {}),
    ...(gen.status === "done" && gen.kind === "image" ? { next: "Show it to the user. The user approves a keyframe in the app (Planos) before animating it: law 6, the recommended path." } : {}),
  };
}
