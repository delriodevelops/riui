import { setObjects, siteStateKey } from "@/lib/domain/set-objects";
import { endFrameOf, firstCutShot, startFrameOf, syncCutsDuration, type Asset, type Project, type Shot, type ShotRepair } from "@/lib/domain/types";
import { resolveLocationView } from "@/lib/domain/spatial";
import { resolveShotSpatial } from "@/lib/domain/spatial-scene";
import { guidanceStatus, imageModelAcceptsSpatialGuide, SPATIAL_GUIDE_SCOPE, videoModelAcceptsSpatialGuide } from "@/lib/domain/spatial-guidance";
import { assetInVariant, variantFor } from "@/lib/domain/variants";
import { carryLegacyStates, continuityAt, type EntityState } from "@/lib/domain/continuity";
import { imageModel, recommendImageModel, videoModel } from "@/lib/providers/catalog";
import { compileKeyframe, compileShotSet } from "./scenecraft";
import { compileHappydirector, compileMagicut, compileMotion, compileShotcaller, cutTimes, speechRefs, startFrameId, videoRefs } from "./video";
import { lintPrompt, lintShot, type Issue } from "./lint";
import { plateIssues, sentence, shotRefs, spatialGuidanceIssue, type PromptContext, type RefSlot } from "./context";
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
  /** Start frame for video (the shot's keyframe or the previous shot's final frame). */
  startFrame?: string;
  /** Final frame for video, when the shot has one. */
  endFrame?: string;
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
  const spatial = resolveShotSpatial(project, resolved.shot, map);
  const guidance = guidanceStatus(project, resolved.shot, map, { aspect: project.settings.aspect });
  const spatialGuide: RefSlot | undefined = guidance.fresh?.mediaId
    ? { mediaId: guidance.fresh.mediaId, role: "spatial-guide", label: guidance.fresh.name, scope: SPATIAL_GUIDE_SCOPE }
    : undefined;
  const continuity = continuityAt(project, shot, map);
  const key = siteStateKey({ project, assets: map, shot: resolved.shot, continuity });
  const own = shot.set?.status === "done" && shot.setApproved !== false &&
    (!shot.set.params?.siteStateKey || shot.set.params.siteStateKey === key) ? shot.set.mediaId : undefined;
  const shared = key && !shot.set && !shot.editOf ? project.shots.find(other => other.id !== shot.id &&
    other.setApproved === true && other.set?.status === "done" && other.set.mediaId && other.set.params?.siteStateKey === key) : undefined;
  const shotIndex = project.shots.findIndex((entry) => entry.id === shot.id);
  const previousShot = shotIndex > 0 ? project.shots[shotIndex - 1] : undefined;
  const chainStartFrame = resolved.shot.chainFromPrevious && resolved.shot.fromKeyframe !== false
    ? previousShot?.endKeyframe?.mediaId
    : undefined;
  return {
    project, assets: map, shot: resolved.shot, rawShot: shot, continuity, spatial, spatialGuide,
    chainStartFrame, endFrame: endFrameOf(resolved.shot),
    editBaseMediaId: base?.keyframe?.mediaId, setMediaId: own ?? shared?.set?.mediaId,
    sharedSetShotId: shared?.id, siteStateKey: key,
    extraRefs: resolved.extraRefs, unresolvedMentions: resolved.unresolved,
  };
}

export function recommendShotImage(ctx: PromptContext, slot: "set" | "keyframe" | "endframe") {
  const count = slot === "set"
    ? setObjects(ctx).filter(a => a.refs.some(r => r.role === "object")).length + Number(ctx.shot.assetIds.some((id) =>
      ctx.assets[id]?.kind === "location" && resolveLocationView(ctx.project, ctx.shot, ctx.assets[id]).ref))
    : shotRefs(withContinuity(stillCtx(ctx), "image")).filter((ref) => ref.role !== "style" && ref.role !== "extra").length;
  // Seedream 5.5 is the project default for stills. Its refs are style cues,
  // so keep the selected model instead of silently switching to Nano Banana.
  return recommendImageModel(ctx.project.settings.imageModel, count, true);
}

export { carryLegacyStates as inheritPlaces } from "@/lib/domain/continuity";

const stateText = (state: EntityState, assets: PromptContext["assets"]) => [
  state.condition && "Condition: " + state.condition,
  state.holder === null ? "Nobody holds it" : state.holder && assets[state.holder] && "Held by " + assets[state.holder].handle,
  state.location && assets[state.location] && "Located at " + assets[state.location].handle,
  state.container && assets[state.container] && "Inside " + assets[state.container].handle,
  state.presence === "absent" && "Absent from the scene",
].filter(Boolean).join(". ");

/** Preserve authored detail and avoid repeating a continuity fact already present verbatim. */
function appendContinuity(existing: string | undefined, fact: string | null | undefined): string | undefined {
  if (!fact?.trim()) return existing;
  if (!existing?.trim()) return fact.trim();
  const normal = (text: string) => text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const normalizedFact = normal(fact);
  if (!normalizedFact || ` ${normal(existing)} `.includes(` ${normalizedFact} `)) return existing;
  return `${existing.trim().replace(/[.\s]+$/, "")}. ${fact.trim()}`;
}

function withContinuity(ctx: PromptContext, kind: "image" | "video", end = false): PromptContext {
  if (!ctx.continuity) return ctx;
  const selected = kind === "image" ? (end ? "after" : ctx.shot.stillBeat ?? "before") : "before";
  const assets = { ...ctx.assets };
  const appearanceIssues: Issue[] = [];
  for (const id of ctx.shot.assetIds) {
    const variant = variantFor(ctx.project, id, ctx.continuity[selected][id]);
    const asset = assets[id];
    if (!variant || !asset) continue;
    const variantAsset = assetInVariant(asset, variant);
    // With its own approved reference the look comes from that image; keep only the short
    // delta as a lock so the change is stated without re-describing the reference.
    assets[id] = variant.approved && variant.mediaId
      ? { ...variantAsset, locks: [...variantAsset.locks, `Appearance variant: ${sentence(variant.change)}`] }
      : variantAsset;
    if (!variant.approved || !variant.mediaId) appearanceIssues.push({
      rule: "variant-reference-pending", severity: "warning", source: "continuidad",
      message: asset.name + " · «" + variant.name + "» espera una referencia aprobada. Solo se usará la descripción del cambio.",
    });
  }
  const opening = { ...ctx.shot.propStates };
  const ending = { ...ctx.shot.endStates };
  for (const id of ctx.shot.assetIds) {
    const before = stateText(ctx.continuity[selected][id] ?? {}, ctx.assets);
    const character = assets[id]?.kind === "character";
    const selectedPlacement = ctx.continuity[selected][id]?.placement;
    if (character) {
      const authored = ctx.rawShot?.propStates[id]?.trim();
      const concrete = authored && /\b(?:[xyz]\s*=|stand(?:s|ing)?|sit(?:s|ting)?|bent|crouch(?:ed|ing)?|kneel(?:s|ing)?|beside|under|behind|between|near|inside|outside|at|on the)\b/i.test(authored);
      if (selectedPlacement && (selected !== "before" || !concrete)) opening[id] = selectedPlacement;
      else if (/^in frame, placed as described in the action[.!]?$/i.test(opening[id]?.trim())) delete opening[id];
    }
    const after = stateText(ctx.continuity.after[id] ?? {}, ctx.assets);
    const startPlacement = ctx.continuity.before[id]?.placement;
    const endPlacement = ctx.continuity.after[id]?.placement;
    if (before) opening[id] = appendContinuity(opening[id], before)!;
    if (kind === "video" && after && after !== before) ending[id] = appendContinuity(ending[id], after)!;
    if (kind === "video" && endPlacement && endPlacement !== startPlacement && (!character || !ctx.shot.endStates?.[id]?.trim()))
      ending[id] = appendContinuity(ending[id], endPlacement)!;
  }
  const differentOpening = kind === "video" && ctx.siteStateKey &&
    siteStateKey({ ...ctx, placementBeat: "before" }) !== ctx.siteStateKey;
  const states = ctx.continuity;
  const assetIds = ctx.shot.assetIds.filter(id => assets[id]?.kind !== "prop" || states[selected][id]?.presence !== "absent"
    || (kind === "video" && (states.during[id]?.presence === "present" || states.after[id]?.presence === "present"
      || states.cutChanges.some(event => event.entityId === id && event.field === "presence" && event.next === "present"))));
  return { ...ctx, placementBeat: selected, assets, appearanceIssues, shot: { ...ctx.shot, assetIds, propStates: opening, endStates: ending },
    ...(differentOpening ? { setMediaId: undefined, sharedSetShotId: undefined } : {}) };
}

function continuityIssues(ctx: PromptContext): Issue[] {
  return (ctx.continuity?.conflicts ?? []).map((issue) => ({
    rule: "continuity-event",
    severity: "warning",
    source: "RIUI (continuidad del guion)",
    message: (ctx.assets[issue.entityId]?.name ?? issue.entityId) + " · " +
      (issue.reason === "unconfirmed-precondition" ? "falta confirmar el estado anterior." :
        issue.reason === "conflicting-precondition" ? "el cambio contradice el último estado conocido." :
        issue.reason === "invalid-cut" ? "el cambio señala un corte que no existe." :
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

const namesOf = (ctx: PromptContext) => [...new Set([...ctx.project.assetIds, ...ctx.shot.assetIds].map(id => ctx.assets[id]).filter(a => a?.kind === "character").map(a => a.name))];

/** Descriptions of assets that travel as images in this prompt; the linter flags if they are repeated. */
function referenceDescriptionsOf(ctx: PromptContext, refs: RefSlot[], includeStartFrame = false) {
  const ids = new Set(refs.map((ref) => ref.assetId).filter((id): id is string => !!id));
  if (refs.some((ref) => ref.role === "set") || includeStartFrame) {
    for (const id of ctx.shot.assetIds) ids.add(id);
  } else if (refs.some((ref) => ref.role === "edit-base")) {
    for (const asset of ctx.shot.assetIds.map((id) => ctx.assets[id])) {
      if (asset?.kind === "location") ids.add(asset.id);
    }
  }
  return [...ids]
    .map((id) => ctx.assets[id])
    .filter((asset): asset is Asset => !!asset)
    .map((asset) => ({ name: asset.name, description: asset.description }));
}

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
  // A localized repair edits an existing approved frame: never attach a spatial guide over it.
  return compileShotImage({ ...ctx, spatialGuide: undefined, repair, editBaseMediaId: generation.mediaId, shot: { ...ctx.shot, editOf: ctx.shot.id } }, modelId);
}

export function compileShotImage(full: PromptContext, modelId = full.project.settings.imageModel): Compiled {
  const model = imageModel(modelId);
  const ctx = {
    ...withContinuity(stillCtx(full), "image"), maxImageRefs: model?.maxRefs, styleImageRefs: model?.refsField === "style_images",
    spatialGuideEnabled: imageModelAcceptsSpatialGuide(model), referenceIssues: [] as Issue[],
  };
  const { prompt, refs } = compileKeyframe(ctx);
  const issues = [
    ...mentionIssues(ctx),
    ...continuityIssues(ctx),
    ...(ctx.appearanceIssues ?? []),
    ...ctx.referenceIssues,
    ...spatialGuidanceIssue(ctx),
    ...(ctx.shot.set?.status === "done" && ctx.shot.setApproved === false ? [{
      rule: "set-review", severity: "warning" as const, source: "biblia §7",
      message: "El decorado está pendiente de revisión. Apruébalo para usarlo como base del fotograma.",
    }] : []),
    ...(!ctx.setMediaId && !ctx.editBaseMediaId ? plateIssues(ctx) : []),
    ...lintShot(ctx.shot, ctx.project, ctx.assets, "image").filter((issue) => {
      if (issue.rule !== "asset-has-ref") return true;
      // The location without a plate already gets one clearer, actionable warning from plateIssues.
      return !Object.values(ctx.assets).some((asset) => asset.kind === "location" && asset.refs.length === 0 && ctx.shot.assetIds.includes(asset.id) && issue.message.includes(`«${asset.name}»`));
    }),
    ...lintPrompt({ prompt, kind: "image", skill: "scenecraft", names: namesOf(ctx), referenceDescriptions: referenceDescriptionsOf(ctx, refs), refCount: refs.length, imageModel: model }),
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
  const ctx = {
    ...withContinuity(stillCtx(full), "image"), maxImageRefs: model?.maxRefs, styleImageRefs: model?.refsField === "style_images",
    spatialGuideEnabled: imageModelAcceptsSpatialGuide(model), referenceIssues: [] as Issue[],
  };
  const { prompt, refs } = compileShotSet(ctx);
  const issues: Issue[] = [
    ...ctx.referenceIssues,
    ...spatialGuidanceIssue(ctx),
    ...plateIssues(ctx),
    ...continuityIssues(ctx),
    ...(refs.some(r => r.role === "plate" || r.role === "reverse") ? [] : [{ rule: "set-without-plate", severity: "warning" as const, message: "El lugar de este plano no tiene plancha: el decorado se inventará desde el texto. Genera antes la plancha.", source: "biblia §3" }]),
    ...lintPrompt({ prompt, kind: "image", skill: "scenecraft", names: namesOf(ctx), referenceDescriptions: referenceDescriptionsOf(ctx, refs), refCount: refs.length, imageModel: model }),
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

/**
 * Compile the final frame of a shot (its end frame), for chaining shots: the video lands on it
 * and the next shot can start from it.
 */
export function compileShotEndImage(full: PromptContext, modelId = full.project.settings.imageModel): Compiled {
  const model = imageModel(modelId);
  const base = withContinuity(full, "image", true);
  const shot = base.shot;
  const endStates = shot.endStates ?? {};
  const endCtx: PromptContext = {
    ...base,
    shot: {
      ...shot,
      action: shot.endAction?.trim() || shot.action || shot.description,
      description: shot.endAction?.trim() || shot.description,
      propStates: { ...shot.propStates, ...endStates },
      endStates: {},
      stillBeat: "after",
      stillAction: undefined,
      editOf: undefined,
    },
    editBaseMediaId: undefined,
    maxImageRefs: model?.maxRefs,
    styleImageRefs: model?.refsField === "style_images",
    spatialGuideEnabled: imageModelAcceptsSpatialGuide(model),
    referenceIssues: [] as Issue[],
  };
  const { prompt, refs } = compileKeyframe(endCtx, "end");
  const issues = [
    ...mentionIssues(endCtx),
    ...continuityIssues(endCtx),
    ...(endCtx.appearanceIssues ?? []),
    ...(endCtx.referenceIssues ?? []),
    ...spatialGuidanceIssue(endCtx),
    ...(!endCtx.setMediaId ? plateIssues(endCtx) : []),
    ...lintShot(endCtx.shot, endCtx.project, endCtx.assets, "image").filter((issue) => {
      if (issue.rule !== "asset-has-ref") return true;
      return !Object.values(endCtx.assets).some((asset) => asset.kind === "location" && asset.refs.length === 0 && endCtx.shot.assetIds.includes(asset.id) && issue.message.includes(`«${asset.name}»`));
    }),
    ...lintPrompt({ prompt, kind: "image", skill: "scenecraft", names: namesOf(endCtx), referenceDescriptions: referenceDescriptionsOf(endCtx, refs), refCount: refs.length, imageModel: model }),
  ];
  const trace = buildPromptTrace({
    kind: "image",
    model: modelId,
    skill: "scenecraft",
    target: "endframe",
    imageModel: model,
    original: full,
    ctx: endCtx,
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
  // Keep the summary separate from the shared per-cut timeline.
  const resolved = withContinuity(full, "video");
  const synced = { ...resolved.shot };
  const cutChanges = resolved.continuity?.cutChanges ?? [];
  if (cutChanges.length && synced.cuts) {
    synced.cuts = synced.cuts.map((cut, index) => {
      const direction = cutChanges.filter(event =>
        event.cut === index + 1 && synced.assetIds.includes(event.entityId) &&
        !(index === 0 && event.beat === "before"),
      ).flatMap(event => {
        const asset = resolved.assets[event.entityId];
        const handle = asset?.handle || (asset ? `the ${asset.kind}` : "");
        const variant = event.field === "appearance" && resolved.project.visualVariants?.find(v => v.id === event.next);
        const fact = event.field === "placement" ? event.next
          : variant ? variant.change
          : event.field === "presence" && event.next === "present" ? "Present in the scene"
          : stateText({ [event.field]: event.next }, resolved.assets);
        if (!handle || !fact || cut.action.toLowerCase().includes(fact.toLowerCase().replace(/\.$/, ""))) return [];
        const timing = event.beat === "before" ? "At opening" : event.beat === "after" ? "By the end" : "During the action";
        return [`${timing}, ${handle}: ${sentence(fact)}`];
      });
      return direction.length ? { ...cut, action: [cut.action, ...direction].filter(Boolean).join(" ") } : cut;
    });
  }
  syncCutsDuration(synced);
  const effectiveStart = startFrameId({ ...resolved, shot: synced });
  const effectiveEnd = model.supportsEnd ? endFrameOf(synced) : undefined;
  const baseCtx = {
    ...resolved, shot: model.supportsEnd ? synced : { ...synced, useEndFrame: false },
    // With a start frame the frame already fixes the opening camera; a spatial guide is only for reference-driven clips.
    spatialGuideEnabled: !effectiveStart && videoModelAcceptsSpatialGuide(model),
    endFrame: effectiveEnd,
  };
  const referenceIssues: Issue[] = [];
  const refs = videoRefs({ ...baseCtx, referenceIssues }, model);
  const sp = speechRefs(baseCtx, model);
  const refVideos = sp.videos.map((v) => v.mediaId);
  let performanceVideoTag: string | undefined;
  const transfer = baseCtx.shot.performance?.transfer;
  if (transfer) {
    const existing = refVideos.indexOf(transfer.mediaId);
    if (existing >= 0) performanceVideoTag = `@video${existing + 1}`;
    else if (refVideos.length < model.maxRefVideos) {
      refVideos.push(transfer.mediaId);
      performanceVideoTag = `@video${refVideos.length}`;
    } else {
      referenceIssues.push({
        rule: "performance-ref-budget", severity: "warning", source: "catálogo",
        message: "El modelo no tiene un hueco libre de vídeo de referencia para la transferencia de actuación. No se adjuntará.",
      });
    }
  }
  const ctx = { ...baseCtx, performanceVideoTag };
  const prompt =
    model.skill === "shotcaller"
      ? compileShotcaller(ctx, model)
      : model.skill === "happydirector"
        ? compileHappydirector(ctx, model)
        : model.skill === "magicut"
          ? compileMagicut(ctx, model)
          : compileMotion(ctx, model);
  const issues = [
    ...mentionIssues(ctx),
    ...continuityIssues(ctx),
    ...(ctx.appearanceIssues ?? []),
    ...referenceIssues,
    ...(cutChanges.some(event => event.field === "appearance" && !(event.cut === 1 && event.beat === "before")) ? [{
      rule: "cut-appearance-change", severity: "warning" as const, source: "continuidad",
      message: "La apariencia cambia dentro del clip. Se describe el cambio en la toma. Para fijar la variante con su propia referencia, prepara el tramo siguiente como otro clip.",
    }] : []),
    ...spatialGuidanceIssue(ctx),
    ...(!effectiveStart && !refs.some(ref => ref.role === "set") ? plateIssues(ctx) : []),
    ...(!model.supportsEnd && endFrameOf(synced) ? [{ rule: "end-frame-unsupported", severity: "warning" as const, source: "catálogo", message: "El modelo no admite fotograma final. Se conserva sin adjuntarlo." }] : []),
    ...lintShot(flatCuts(ctx.shot), ctx.project, ctx.assets, "video").filter((issue) => !(issue.rule === "video-needs-keyframe" && !!effectiveStart)),
    ...lintPrompt({ prompt, kind: "video", skill: model.skill, names: namesOf(ctx), referenceDescriptions: referenceDescriptionsOf(ctx, refs, !!effectiveStart), refCount: refs.length, videoModel: model, duration: ctx.shot.duration }),
  ];
  const startFrame = effectiveStart;
  const endFrame = effectiveEnd;
  const refAudios = sp.audios.map((a) => a.mediaId);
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
    endFrame,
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
    endFrame,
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
