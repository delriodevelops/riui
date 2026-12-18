import { firstCutShot, startFrameOf, syncCutsDuration, type Asset, type Project, type Shot } from "@/lib/domain/types";
import { imageModel, videoModel } from "@/lib/providers/catalog";
import { compileKeyframe, compileShotSet } from "./scenecraft";
import { compileHappydirector, compileMagicut, compileMotion, compileShotcaller, cutTimes, speechRefs, videoRefs } from "./video";
import { lintPrompt, lintShot, type Issue } from "./lint";
import type { PromptContext, RefSlot } from "./context";
import { resolveShotMentions } from "./mentions";

export type { Issue } from "./lint";
export type { RefSlot, PromptContext } from "./context";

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
}

export function buildContext(project: Project, assets: Asset[] | Record<string, Asset>, shot: Shot): PromptContext {
  const map = Array.isArray(assets) ? Object.fromEntries(assets.map((a) => [a.id, a])) : assets;
  const base = shot.editOf ? project.shots.find((s) => s.id === shot.editOf) : undefined;
  const resolved = resolveShotMentions(project, map, inheritPlaces(project, shot));
  return { project, assets: map, shot: resolved.shot, editBaseMediaId: base?.keyframe?.mediaId, setMediaId: shot.set?.status === "done" ? shot.set.mediaId : undefined, extraRefs: resolved.extraRefs, unresolvedMentions: resolved.unresolved };
}

/**
 * A shot starts where the previous one left each person and prop (its endStates), unless it says
 * otherwise. Only what this shot shows or keeps off screen is carried over.
 */
export function inheritPlaces(project: Project, shot: Shot): Shot {
  const prev = project.shots[project.shots.findIndex((s) => s.id === shot.id) - 1];
  const ends = prev?.endStates ?? {};
  const carried = Object.entries(ends).filter(([id, v]) => v.trim() && !shot.propStates[id]?.trim() && (shot.assetIds.includes(id) || project.assetIds.includes(id)));
  return carried.length ? { ...shot, propStates: { ...Object.fromEntries(carried), ...shot.propStates } } : shot;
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
const stillCtx = (ctx: PromptContext): PromptContext => (ctx.shot.cuts?.length ? { ...ctx, shot: firstCutShot(ctx.shot) } : ctx);

/** All the action of a clip in one text, cuts marked, for compilers and rules that read a single action. */
function flatCuts(shot: Shot): Shot {
  if (!shot.cuts?.length) return shot;
  const t = cutTimes(shot.cuts);
  const action = shot.cuts.map((c, i) => `${t[i][0]}–${t[i][1]} s, shot ${i + 1}: ${c.action.trim().replace(/\.?$/, ".")}`).join(" Hard cut. ");
  return { ...shot, action };
}

/** Compile the keyframe (image) prompt of a shot for the project's image model. */
export function compileShotImage(full: PromptContext, modelId = full.project.settings.imageModel): Compiled {
  const ctx = stillCtx(full);
  const model = imageModel(modelId);
  const { prompt, refs } = compileKeyframe(ctx);
  const issues = [
    ...mentionIssues(ctx),
    ...lintShot(ctx.shot, ctx.project, ctx.assets, "image"),
    ...lintPrompt({ prompt, kind: "image", skill: "scenecraft", names: namesOf(ctx), refCount: refs.length, imageModel: model }),
  ];
  return { kind: "image", model: modelId, skill: "scenecraft", prompt, refs, refAudios: [], refVideos: [], issues, chars: prompt.length };
}

/** Compile the empty set of a shot: its location plate rephotographed from the shot's camera. */
export function compileShotSetImage(full: PromptContext, modelId = full.project.settings.imageModel): Compiled {
  const ctx = stillCtx(full);
  const model = imageModel(modelId);
  const { prompt, refs } = compileShotSet(ctx);
  const issues: Issue[] = [
    ...(refs.length ? [] : [{ rule: "set-without-plate", severity: "warning" as const, message: "El lugar de este plano no tiene plancha: el decorado se inventará desde el texto. Genera antes la plancha.", source: "biblia §3" }]),
    ...lintPrompt({ prompt, kind: "image", skill: "scenecraft", names: namesOf(ctx), refCount: refs.length, imageModel: model }),
  ];
  return { kind: "image", model: modelId, skill: "scenecraft", prompt, refs, refAudios: [], refVideos: [], issues, chars: prompt.length };
}

/** Compile the video prompt of a shot with the skill its video model calls for. */
export function compileShotVideo(full: PromptContext, modelId = full.project.settings.videoModel): Compiled {
  const model = videoModel(modelId);
  if (!model) throw new Error(`Modelo de vídeo desconocido: ${modelId}`);
  // Only shotcaller calls shots; the other compilers read the cuts as one timed action.
  const synced = { ...full.shot };
  syncCutsDuration(synced);
  const ctx = { ...full, shot: model.skill === "shotcaller" ? synced : flatCuts(synced) };
  const prompt =
    model.skill === "shotcaller"
      ? compileShotcaller(ctx, model)
      : model.skill === "happydirector"
        ? compileHappydirector(ctx, model)
        : model.skill === "magicut"
          ? compileMagicut(ctx, model)
          : compileMotion(ctx, model);
  const refs = videoRefs(ctx, model);
  const sp = speechRefs(ctx, model);
  const issues = [
    ...mentionIssues(ctx),
    ...lintShot(flatCuts(ctx.shot), ctx.project, ctx.assets, "video"),
    ...lintPrompt({ prompt, kind: "video", skill: model.skill, names: namesOf(ctx), refCount: refs.length, videoModel: model, duration: ctx.shot.duration }),
  ];
  return {
    kind: "video",
    model: modelId,
    skill: model.skill,
    prompt,
    refs,
    startFrame: startFrameOf(ctx.shot),
    refAudios: sp.audios.map((a) => a.mediaId),
    refVideos: sp.videos.map((v) => v.mediaId),
    issues,
    chars: prompt.length,
  };
}

export { compileFaceLock, compileOutfit, compileSheet } from "./castkit";
export { compileLocationPlate, compilePropPlate } from "./scenecraft";
export { compileVoiceSheet, voiceSheetTiming } from "./voicesheet";
export { lintPrompt, lintShot };
export { resolveShotMentions } from "./mentions";
export { blockingIssues, HARD_RULES } from "./lint";
