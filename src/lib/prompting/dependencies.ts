import { buildContext, compileShotEndImage, compileShotImage, compileShotSetImage, compileShotVideo, type Compiled, type PromptContext } from "./index";
import type { Asset, Generation, Project, Shot } from "@/lib/domain/types";

export type ShotSlot = "set" | "keyframe" | "endframe" | "video";
export const DEPENDENCY_SCHEMA = 1;

export function dependenciesFor(ctx: PromptContext, slot: ShotSlot, compiled: Compiled) {
  const shot = ctx.shot;
  const { aspect, videoResolution, draft } = ctx.project.settings;
  const ids = new Set(shot.assetIds);
  const scope = (state: NonNullable<PromptContext["continuity"]>["before"] | undefined) =>
    Object.entries(state ?? {}).filter(([id]) => ids.has(id)).sort(([a], [b]) => a.localeCompare(b))
      .map(([id, fields]) => [id, Object.entries(fields).sort(([a], [b]) => a.localeCompare(b))]);
  return {
    version: DEPENDENCY_SCHEMA,
    aspect,
    ...(slot === "video" ? { videoResolution, draft, duration: shot.duration } : {}),
    inputs: compiled.refs.map((ref) => [ref.mediaId, ref.role, ref.scope]),
    startFrame: compiled.startFrame ?? null,
    ...(slot === "video" ? { endFrame: compiled.endFrame ?? null } : {}),
    audios: compiled.refAudios,
    videos: compiled.refVideos,
    ...(slot === "set" ? {} : {
      before: scope(slot === "endframe" ? ctx.continuity?.after :
        shot.stillBeat === "after" && slot === "keyframe" ? ctx.continuity?.after :
        shot.stillBeat === "during" && slot === "keyframe" ? ctx.continuity?.during : ctx.continuity?.before),
      ...(slot === "video" ? { after: scope(ctx.continuity?.after) } : {}),
    }),
  };
}

export function shotFreshness(project: Project, assets: Record<string, Asset>, shot: Shot, slot: ShotSlot, generation?: Generation) {
  if (!generation || generation.status !== "done" || !generation.params.dependencies) return "unknown";
  const ctx = buildContext(project, assets, shot);
  try {
    const compiled = slot === "set" ? compileShotSetImage(ctx, generation.model) :
      slot === "keyframe" ? compileShotImage(ctx, generation.model) :
      slot === "endframe" ? compileShotEndImage(ctx, generation.model) : compileShotVideo(ctx, generation.model);
    const current = dependenciesFor(ctx, slot, compiled);
    const previous = generation.params.dependencies;
    const prompt = generation.params.sourcePrompt ?? generation.prompt;
    return prompt === compiled.prompt && JSON.stringify(current) === JSON.stringify(previous) ? "current" : "stale";
  } catch {
    return "stale";
  }
}
