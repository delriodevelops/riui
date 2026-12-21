import type { IntakePlan } from "@/lib/intake/intake";
import { videoModel } from "@/lib/providers/catalog";

export function clipGuidance(id?: string) {
  const model = id && videoModel(id);
  return `Preserve numbered storyboards and explicit clip boundaries. For an unnumbered screenplay, plan clips in shots and individual camera setups in cuts. ${model ? `Each clip must fit ${model.minDuration}–${model.maxDuration} s and at most ${model.maxRefImages} image references.` : "Respect the selected model limits."}
Prefer one reference-driven clip for a continuous scene with stable cast, location, lighting and props. Keep each action readable (aim for at least 2.5 s per cut). Split at natural beats when duration or references overflow, the location changes, or an exact handoff needs separate control. Preserve explicit timings. Sum cut durations. Assign state events to their cut. Describe opening positions, timed action and end states.
For directional travel with known screen projection, set travel, mover (visual handle in English) and landmark (fixed visible anchor in English) on the moving cut only. Specify what leads and what follows in action. Never infer screen right from east alone. Recheck projection after a reverse angle.`;
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function replaceTextWithHandles(text: string, assets: { kind: string; name: string; handle?: string | null }[]) {
  let out = text;
  for (const asset of assets) {
    const name = asset.name.trim();
    const handle = asset.handle?.trim();
    if (name.length < 2 || !handle || name.toLowerCase() === handle.toLowerCase()) continue;
    if (asset.kind !== "character") continue;
    out = out.replace(new RegExp(`@[\\p{L}\\d_-]+|(?<![\\p{L}\\d_])${escapeRegExp(name)}(?![\\p{L}\\d_])`, "giu"), match => match.startsWith("@") ? match : handle);
  }
  return out;
}

/** Only transform generated visual fields. Preserve the script, titles, evidence and user timings. */
export function prepareIntakePrompts(plan: IntakePlan, modelId: string, source: string) {
  const model = videoModel(modelId);
  const timed = /\b\d+(?:[.,]\d+)?\s*(?:s|secs?|seconds?|seg(?:undos?)?)\b|\d+:\d+|\d+\s*["″]/i.test(source);
  const clean = (text: string) => replaceTextWithHandles(text, plan.assets);
  const bible = plan.bible;
  if (bible) {
    for (const key of ["look", "light", "geography"] as const) if (bible[key]) bible[key] = clean(bible[key]);
    if (bible.rules) bible.rules = bible.rules.map(clean);
    if (bible.forbidden) bible.forbidden = bible.forbidden.map(clean);
  }
  for (const asset of plan.assets) {
    if (asset.description) asset.description = clean(asset.description);
    if (asset.locks) asset.locks = asset.locks.map(clean);
    if (asset.scale) asset.scale = clean(asset.scale);
  }
  for (const shot of plan.shots) {
    shot.cuts = shot.cuts?.map(cut => ({ ...cut, ...(cut.mover && { mover: clean(cut.mover) }), ...(cut.landmark && { landmark: clean(cut.landmark) }), camera: clean(cut.camera), action: clean(cut.action) })) ?? shot.cuts;
    if (model && !timed) shot.duration = Math.max(model.minDuration, Math.min(model.maxDuration, shot.duration));
    for (const key of ["action", "stillAction", "camera", "notes"] as const) if (shot[key]) shot[key] = clean(shot[key]);
    for (const states of [shot.propStates, shot.endStates]) {
      for (const key of Object.keys(states)) states[key] = clean(states[key]);
    }
  }
}
