import { firstCutShot, startFrameOf, syncCutsDuration, type Asset, type Project, type Shot, type ShotRepair } from "@/lib/domain/types";
import { resolveLocationView } from "@/lib/domain/spatial";
import { assetInVariant, variantFor } from "@/lib/domain/variants";
import { carryLegacyStates, continuityAt, type EntityState } from "@/lib/domain/continuity";
import { imageModel, recommendImageModel, videoModel } from "@/lib/providers/catalog";
import { compileKeyframe, compileShotSet } from "./scenecraft";
import { compileHappydirector, compileMagicut, compileMotion, compileShotcaller, cutTimes, speechRefs, videoRefs } from "./video";
import { lintPrompt, lintShot, type Issue } from "./lint";
import { plateIssues, shotRefs, type PromptContext, type RefSlot } from "./context";
import { resolveShotMentions } from "./mentions";
import { buildPromptTrace, type PromptTrace } from "./trace";

export type { Issue } from "./lint";
export type { RefSlot, PromptContext } from "./context";
export type {
  PromptTrace,
  TraceArtifact,
  TraceReference,
  TraceReferenceOrigin,
  TraceReferenceKind,
  TraceSource,
  TraceSourceKind,
  TraceStatus,
  TraceTarget,
  TraceValue,
} from "./trace";
export { hashPrompt, TRACE_HASH, TRACE_SCHEMA } from "./trace";

export interface Compiled {
  kind: "image" | "video";
  model: string;
  skill: string;
  prompt: string;
  /** Reference images in order (for video: identity references, @image1…). */
  refs: RefSlot[];
  /** Start frame for video (the shot's keyframe). */
  startFrame?: string;
  /** Speech references for video: dialogue audio (@audioN) and voice videos (@videoN). */
  refAudios: string[];
  refVideos: string[];
  issues: Issue[];
  chars: number;
  /**
   * Deterministic provenance manifest: which input fields produced this prompt
   * and its attached references, in attachment order. Same data in browser
   * preview and server compile.
   */
  trace: PromptTrace;
}

export function buildContext(project: Project, assets: Asset[] | Record<string, Asset>, shot: Shot): PromptContext {
  const map = Array.isArray(assets) ? Object.fromEntries(assets.map((a) => [a.id, a])) : assets;
  const base = shot.editOf ? project.shots.find((s) => s.id === shot.editOf) : undefined;
  const resolved = resolveShotMentions(project, map, carryLegacyStates(project, shot, map));
  return { project, assets: map, shot: resolved.shot, rawShot: shot, continuity: continuityAt(project, shot, map), editBaseMediaId: base?.keyframe?.mediaId, setMediaId: shot.set?.status === "done" && shot.setApproved !== false ? shot.set.mediaId : undefined, extraRefs: resolved.extraRefs, unresolvedMentions: resolved.unresolved };
}

export function recommendShotImage(ctx: PromptContext, slot: "set" | "keyframe") {
  const count = slot === "set"
    ? Number(ctx.shot.assetIds.some((id) =>
      ctx.assets[id]?.kind === "location" && resolveLocationView(ctx.project, ctx.shot, ctx.assets[id]).ref))
    : shotRefs(withContinuity(stillCtx(ctx), "image")).filter((ref) => ref.role !== "style" && ref.role !== "extra").length;
  return recommendImageModel(ctx.project.settings.imageModel, count);
}

export { carryLegacyStates as inheritPlaces } from "@/lib/domain/continuity";

const stateText = (state: EntityState, assets: PromptContext["assets"]) => [
  state.condition && "Condition: " + state.condition,
  state.holder === null ? "Nobody holds it" : state.holder && assets[state.holder] && "Held by " + assets[state.holder].handle,
  state.location && assets[state.location] && "Located at " + assets[state.location].handle,
  state.presence === "absent" && "Absent from the scene",
].filter(Boolean).join(". ");

function withContinuity(ctx: PromptContext, kind: "image" | "video"): PromptContext {
  if (!ctx.continuity) return ctx;
  const selected = kind === "image" ? ctx.shot.stillBeat ?? "before" : "before";
  const assets = { ...ctx.assets };
  const appearanceIssues: Issue[] = [];
  for (const id of ctx.shot.assetIds) {
    const variant = variantFor(ctx.project, id, ctx.continuity[selected][id]);
    const asset = assets[id];
    if (!variant || !asset) continue;
    assets[id] = assetInVariant(asset, variant);
    if (!variant.approved || !variant.mediaId) appearanceIssues.push({
      rule: "variant-reference-pending", severity: "warning", source: "continuidad",
      message: asset.name + " · «" + variant.name + "» espera una referencia aprobada. Solo se usará la descripción del cambio.",
    });
  }
  const opening = { ...ctx.shot.propStates };
  const ending = { ...ctx.shot.endStates };
  for (const id of ctx.shot.assetIds) {
    const before = stateText(ctx.continuity[selected][id] ?? {}, ctx.assets);
    const after = stateText(ctx.continuity.after[id] ?? {}, ctx.assets);
    if (before) opening[id] = [opening[id], before].filter(Boolean).join(". ");
    if (kind === "video" && after && after !== before) ending[id] = [ending[id], after].filter(Boolean).join(". ");
  }
  return { ...ctx, assets, appearanceIssues, shot: { ...ctx.shot, propStates: opening, endStates: ending } };
}

function continuityIssues(ctx: PromptContext): Issue[] {
  return (ctx.continuity?.conflicts ?? []).map((issue) => ({
    rule: "continuity-event",
    severity: "warning",
    source: "RIUI (continuidad del guion)",
    message: (ctx.assets[issue.entityId]?.name ?? issue.entityId) + " · " +
      (issue.reason === "unconfirmed-precondition" ? "falta confirmar el estado anterior." :
        issue.reason === "conflicting-precondition" ? "el cambio contradice el último estado conocido." :
        "el cambio menciona una entidad o un valor inválido.") + " «" + issue.evidence + "»",
  }));
}

/** A mention that points at nothing would reach the model as a stray word. */
function mentionIssues(ctx: PromptContext): Issue[] {
  return (ctx.unresolvedMentions ?? []).map((slug) => ({
    rule: "unknown-mention",
    severity: "warning" as const,
    message: `@${slug} no existe en el proyecto: se enviará como texto normal. Revisa el nombre o créalo en Recursos.`,
    source: "RIUI (menciones con @)",
    match: `@${slug}`,
  }));
}

const namesOf = (ctx: PromptContext) => Object.values(ctx.assets).filter((a) => a.kind === "character").map((a) => a.name);

/** A still sees one instant: a multi-shot clip is framed like its first cut. */
const stillCtx = (ctx: PromptContext): PromptContext => {
  const shot = ctx.shot.cuts?.length ? firstCutShot(ctx.shot) : ctx.shot;
  return { ...ctx, shot: { ...shot, action: shot.stillAction || shot.action } };
};

/** All the action of a clip in one text, cuts marked, for compilers and rules that read a single action. */
function flatCuts(shot: Shot): Shot {
  if (!shot.cuts?.length) return shot;
  const t = cutTimes(shot.cuts);
  const action = shot.cuts.map((c, i) => `${t[i][0]}–${t[i][1]} s, shot ${i + 1}: ${c.action.trim().replace(/\.?$/, ".")}`).join(" Hard cut. ");
  return { ...shot, action };
}

/** Compile the keyframe (image) prompt of a shot for the project's image model. */
export function compileShotRepair(ctx: PromptContext, repair: ShotRepair, modelId: string): Compiled {
  const generation = [ctx.shot.keyframe, ...ctx.shot.keyframeVersions].find((entry) => entry?.id === repair.generationId);
  if (!generation?.mediaId || generation.status !== "done") throw new Error("Falta el fotograma que se va a retocar.");
  const model = imageModel(modelId);
  if (!model || (model.provider !== "mock" && model.refsField !== "image_urls") || model.maxRefs < 1) {
    throw new Error("Elige un modelo que edite imágenes de contenido.");
  }
  return compileShotImage({ ...ctx, repair, editBaseMediaId: generation.mediaId, shot: { ...ctx.shot, editOf: ctx.shot.id } }, modelId);
}

export function compileShotImage(full: PromptContext, modelId = full.project.settings.imageModel): Compiled {
  const model = imageModel(modelId);
  const ctx = { ...withContinuity(stillCtx(full), "image"), maxImageRefs: model?.maxRefs, styleImageRefs: model?.refsField === "style_images", referenceIssues: [] as Issue[] };
  const { prompt, refs } = compileKeyframe(ctx);
  const issues = [
    ...mentionIssues(ctx),
    ...continuityIssues(ctx),
    ...(ctx.appearanceIssues ?? []),
    ...ctx.referenceIssues,
    ...(ctx.shot.set?.status === "done" && ctx.shot.setApproved === false ? [{
      rule: "set-review", severity: "warning" as const, source: "biblia §7",
      message: "El decorado está pendiente de revisión. Apruébalo para usarlo como base del fotograma.",
    }] : []),
    ...(!ctx.setMediaId && !ctx.editBaseMediaId ? plateIssues(ctx) : []),
    ...lintShot(ctx.shot, ctx.project, ctx.assets, "image"),
    ...lintPrompt({ prompt, kind: "image", skill: "scenecraft", names: namesOf(ctx), refCount: refs.length, imageModel: model }),
  ];
  const trace = buildPromptTrace({
    kind: "image",
    model: modelId,
    skill: "scenecraft",
    target: full.repair ? "repair" : "keyframe",
    imageModel: model,
    original: full,
    ctx,
    prompt,
    refs,
    startFrame: undefined,
    refAudios: [],
    refVideos: [],
    issues,
  });
  return { kind: "image", model: modelId, skill: "scenecraft", prompt, refs, refAudios: [], refVideos: [], issues, chars: prompt.length, trace };
}

/** Compile the empty set of a shot: its location plate rephotographed from the shot's camera. */
export function compileShotSetImage(full: PromptContext, modelId = full.project.settings.imageModel): Compiled {
  const model = imageModel(modelId);
  const ctx = { ...stillCtx(full), maxImageRefs: model?.maxRefs, styleImageRefs: model?.refsField === "style_images", referenceIssues: [] as Issue[] };
  const { prompt, refs } = compileShotSet(ctx);
  const issues: Issue[] = [
    ...ctx.referenceIssues,
    ...plateIssues(ctx),
    ...(refs.length ? [] : [{ rule: "set-without-plate", severity: "warning" as const, message: "El lugar de este plano no tiene plancha: el decorado se inventará desde el texto. Genera antes la plancha.", source: "biblia §3" }]),
    ...lintPrompt({ prompt, kind: "image", skill: "scenecraft", names: namesOf(ctx), refCount: refs.length, imageModel: model }),
  ];
  const trace = buildPromptTrace({
    kind: "image",
    model: modelId,
    skill: "scenecraft",
    target: "set",
    imageModel: model,
    original: full,
    ctx,
    prompt,
    refs,
    startFrame: undefined,
    refAudios: [],
    refVideos: [],
    issues,
  });
  return { kind: "image", model: modelId, skill: "scenecraft", prompt, refs, refAudios: [], refVideos: [], issues, chars: prompt.length, trace };
}

/** Compile the video prompt of a shot with the skill its video model calls for. */
export function compileShotVideo(full: PromptContext, modelId = full.project.settings.videoModel): Compiled {
  const model = videoModel(modelId);
  if (!model) throw new Error(`Modelo de vídeo desconocido: ${modelId}`);
  // Only shotcaller calls shots; the other compilers read the cuts as one timed action.
  const resolved = withContinuity(full, "video");
  const synced = { ...resolved.shot };
  syncCutsDuration(synced);
  const ctx = { ...resolved, shot: model.skill === "shotcaller" ? synced : flatCuts(synced) };
  const prompt =
    model.skill === "shotcaller"
      ? compileShotcaller(ctx, model)
      : model.skill === "happydirector"
        ? compileHappydirector(ctx, model)
        : model.skill === "magicut"
          ? compileMagicut(ctx, model)
          : compileMotion(ctx, model);
  const referenceIssues: Issue[] = [];
  const refs = videoRefs({ ...ctx, referenceIssues }, model);
  const sp = speechRefs(ctx, model);
  const issues = [
    ...mentionIssues(ctx),
    ...continuityIssues(ctx),
    ...(ctx.appearanceIssues ?? []),
    ...referenceIssues,
    ...(!startFrameOf(ctx.shot) ? plateIssues(ctx) : []),
    ...lintShot(flatCuts(ctx.shot), ctx.project, ctx.assets, "video"),
    ...lintPrompt({ prompt, kind: "video", skill: model.skill, names: namesOf(ctx), refCount: refs.length, videoModel: model, duration: ctx.shot.duration }),
  ];
  const startFrame = startFrameOf(ctx.shot);
  const refAudios = sp.audios.map((a) => a.mediaId);
  const refVideos = sp.videos.map((v) => v.mediaId);
  const trace = buildPromptTrace({
    kind: "video",
    model: modelId,
    skill: model.skill,
    target: "video",
    videoModel: model,
    original: full,
    ctx,
    prompt,
    refs,
    startFrame,
    refAudios,
    refVideos,
    issues,
  });
  return {
    kind: "video",
    model: modelId,
    skill: model.skill,
    prompt,
    refs,
    startFrame,
    refAudios,
    refVideos,
    issues,
    chars: prompt.length,
    trace,
  };
}

export { compileFaceLock, compileOutfit, compileSheet } from "./castkit";
export { compileLocationPlate, compilePropPlate } from "./scenecraft";
export { compileVoiceSheet, voiceSheetTiming } from "./voicesheet";
export { lintPrompt, lintShot };
export { resolveShotMentions } from "./mentions";
export { blockingIssues, HARD_RULES } from "./lint";
