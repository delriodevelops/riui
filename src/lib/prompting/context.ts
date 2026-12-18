import type { Asset, AssetRef, Project, Shot } from "@/lib/domain/types";
import { SHOT_SIZES } from "@/lib/domain/types";

/**
 * Everything a compiler needs, resolved. Compilers are pure functions of this
 * context, so they run the same on the server (to generate) and in the browser
 * (to preview and lint as the user types).
 */
export interface PromptContext {
  project: Project;
  /** Assets of the project, by id. */
  assets: Record<string, Asset>;
  shot: Shot;
  /** Keyframe media id of the shot this one edits, when shot.editOf is set. */
  editBaseMediaId?: string;
  /** The shot's approved empty set (shot.set), when it is done: the keyframe adds the cast to it. */
  setMediaId?: string;
  /** References brought in by @mentions of other shots or loose resources (see mentions.ts). */
  extraRefs?: RefSlot[];
  /** @mentions that point at nothing in the project. */
  unresolvedMentions?: string[];
}

/** One attached image, in the order the prompt refers to it. */
export interface RefSlot {
  mediaId: string;
  role: AssetRef["role"] | "edit-base" | "set" | "extra";
  assetId?: string;
  /** Shown in the interface for references with no asset ("@plano-2"). */
  label?: string;
  /** What this image contributes and what it must not contribute. */
  scope: string;
}

export const sizeEn = (shot: Shot) => SHOT_SIZES.find((s) => s.id === shot.size)?.en ?? "shot";

export const shotAssets = (ctx: PromptContext) =>
  ctx.shot.assetIds.map((id) => ctx.assets[id]).filter((a): a is Asset => !!a);

export const byKind = (ctx: PromptContext, kind: Asset["kind"]) => shotAssets(ctx).filter((a) => a.kind === kind);

/** Characters of the project that are NOT in this shot. */
export const absentCharacters = (ctx: PromptContext) =>
  ctx.project.assetIds
    .map((id) => ctx.assets[id])
    .filter((a): a is Asset => !!a && a.kind === "character" && !ctx.shot.assetIds.includes(a.id));

const handleOf = (a: Asset) => a.handle || `the ${a.kind}`;

/**
 * Ordered references for a shot keyframe. Order rule (scenecraft + tests):
 * edit base first, then characters (sheet, or face + outfit), then the location
 * plate for the shot's view, then props, then style.
 */
export function shotRefs(ctx: PromptContext): RefSlot[] {
  const slots: RefSlot[] = [];
  if (ctx.shot.editOf && ctx.editBaseMediaId) {
    slots.push({
      mediaId: ctx.editBaseMediaId,
      role: "edit-base",
      scope: "the base frame to edit: everything in it stays identical except what CHANGE describes",
    });
  }
  const onSet = !slots.length && !!ctx.setMediaId;
  if (onSet) {
    slots.push({
      mediaId: ctx.setMediaId!,
      role: "set",
      scope: "the set of this shot, already framed by the camera: keep it exactly — the place, every object in it, the camera position, the lens, the framing, the light and the grade; only the people and objects described are added",
    });
  }
  const add = (a: Asset, ref: AssetRef, scope: string) => slots.push({ mediaId: ref.mediaId, role: ref.role, assetId: a.id, scope });
  for (const a of byKind(ctx, "character")) {
    const sheet = a.refs.find((r) => r.role === "sheet");
    if (sheet) {
      add(a, sheet, `${handleOf(a)} — 100% this face, hair and outfit; seen from behind, the back panel rules: the same hair colour, length and cut. Not used: the grey backdrop, the panel layout and the headless front panel; always one whole person with a head`);
      continue;
    }
    const face = a.refs.find((r) => r.role === "face");
    const outfit = a.refs.find((r) => r.role === "outfit");
    if (face) add(a, face, `${handleOf(a)} — only the face, bone structure, skin and hair. Not used: the clothing, the backdrop and the lighting of this image`);
    if (outfit) add(a, outfit, `${handleOf(a)} — only the outfit, garment for garment. Not used: the face, the backdrop and the lighting of this image`);
  }
  for (const a of onSet ? [] : byKind(ctx, "location")) {
    const wanted = ctx.shot.view === "reverse" ? "reverse" : "plate";
    const ref = a.refs.find((r) => r.role === wanted) ?? a.refs.find((r) => r.role === "plate");
    if (ref) add(a, ref, `${handleOf(a)}, ${ref.role === "reverse" ? "reverse view" : "master view"} — geography, materials, colours and light direction only. Its camera position and framing are never reproduced, and its emptiness is not inherited: people and objects of this shot are placed as described`);
  }
  for (const a of byKind(ctx, "prop")) {
    const ref = a.refs.find((r) => r.role === "object");
    if (ref) add(a, ref, `${handleOf(a)} — 100% this design. Not used: the grey backdrop or any duplicated panel. This image carries no size${a.scale ? `; the size is: ${a.scale}` : ""}`);
  }
  for (const a of byKind(ctx, "style")) {
    const ref = a.refs.find((r) => r.role === "style");
    if (ref) add(a, ref, "look and grade only — colour, contrast, grain. Not used: its content or composition");
  }
  for (const r of ctx.extraRefs ?? []) slots.push(r);
  return slots;
}

/** Asset text that travels into every prompt the asset appears in. */
export function assetLine(a: Asset, state?: string): string {
  const parts = [a.description.trim()];
  if (a.scale) parts.push(`Size: ${a.scale.trim().replace(/\.?$/, ".")}`);
  if (a.locks.length) parts.push(a.locks.map((l) => l.replace(/\.?$/, ".")).join(" "));
  if (state) parts.push(`In this shot: ${state.replace(/\.?$/, ".")}`);
  return parts.filter(Boolean).join(" ");
}

export const sentence = (s: string) => s.trim().replace(/\s+/g, " ").replace(/([^.!?:])$/, "$1.");
export const joinParas = (...paras: (string | false | undefined | null)[]) =>
  paras.filter((p): p is string => !!p && p.trim().length > 0).join("\n\n");
