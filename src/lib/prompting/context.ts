import { resolveLocationView, unexplainedAxisCrossing } from '@/lib/domain/spatial';
import { type Asset, type AssetRef, type Project, type Shot } from "@/lib/domain/types";
import type { continuityAt } from "@/lib/domain/continuity";
import type { Issue } from "./lint";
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
  /**
   * The shot as authored, before buildContext() resolved @mentions and inherited
   * legacy states into `shot`. Provenance only: compilers never read it.
   */
  rawShot?: Shot;
  /** Keyframe media id of the shot this one edits, when shot.editOf is set. */
  editBaseMediaId?: string;
  /** The shot's approved empty set (shot.set), when it is done: the keyframe adds the cast to it. */
  setMediaId?: string;
  /** References brought in by @mentions of other shots or loose resources (see mentions.ts). */
  extraRefs?: RefSlot[];
  /** @mentions that point at nothing in the project. */
  unresolvedMentions?: string[];
  continuity?: ReturnType<typeof continuityAt>;
  referenceIssues?: Issue[];
  appearanceIssues?: Issue[];
  repair?: import("@/lib/domain/types").ShotRepair;
  maxImageRefs?: number;
  styleImageRefs?: boolean;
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
    if (face) add(a, face, `${handleOf(a)} — ${face.facePanelOnly ? 'only the large face panel: face, bone structure, skin and hair' : 'only the face, bone structure, skin and hair'}. Not used: the clothing, the backdrop and the lighting of this image`);
    if (outfit) add(a, outfit, `${handleOf(a)} — only the outfit, garment for garment. Not used: the face, the backdrop and the lighting of this image`);
  }
  for (const a of onSet ? [] : byKind(ctx, "location")) {
    const { ref, verified } = resolveLocationView(ctx.project, ctx.shot, a);
    if (ref) add(a, ref, `${handleOf(a)}, ${ref.role === "reverse" ? "reverse view" : "master view"} — geography, materials, colours and light direction only. Its camera position and framing are never reproduced, and its emptiness is not inherited: people and objects of this shot are placed as described. ${verified?.landmarks ? "Verified landmarks: " + verified.landmarks : ""}`);
  }
  for (const a of byKind(ctx, "prop")) {
    const ref = a.refs.find((r) => r.role === "object");
    if (ref) add(a, ref, `${handleOf(a)} — 100% this design. Not used: the grey backdrop or any duplicated panel. This image carries no size${a.scale ? "; the size is the one written for it" : ""}`);
  }
  for (const a of byKind(ctx, "style")) {
    const ref = a.refs.find((r) => r.role === "style");
    if (ref) add(a, ref, "look and grade only — colour, contrast, grain. Not used: its content or composition");
  }
  for (const r of ctx.extraRefs ?? []) slots.push(r);
  return slots;
}

/** Preserve skill order within the chosen references. Optional style and extras yield first. */
export function fitImageRefs(slots: RefSlot[], limit: number, issues?: Issue[]): RefSlot[] {
  const optional = (slot: RefSlot) => slot.role === "style" || slot.role === "extra";
  const required = slots.filter((slot) => !optional(slot));
  const allowedExtras = Math.max(0, limit - required.length);
  const kept = new Set([...required.slice(0, limit), ...slots.filter(optional).slice(0, allowedExtras)]);
  if (kept.size < slots.length) issues?.push({
    rule: "reference-budget", severity: "warning", source: "catálogo",
    message: required.length > limit
      ? "El modelo admite " + limit + " referencias y el plano necesita " + required.length + ". Elige un modelo compatible o revisa los elementos del encuadre."
      : "Se han omitido referencias adicionales para respetar el límite del modelo.",
  });
  return slots.filter((slot) => kept.has(slot));
}

export function imageScopes(ctx: PromptContext, slots: RefSlot[]): RefSlot[] {
  const refs = fitImageRefs(slots, ctx.maxImageRefs ?? Infinity, ctx.referenceIssues);
  if (!ctx.styleImageRefs) return refs;
  if (refs.some((ref) => ref.role !== "style")) ctx.referenceIssues?.push({
    rule: "style-only-conditioning", severity: "warning", source: "catálogo",
    message: "Este modelo recibe imágenes de estilo. Para conservar identidad, geometría o un decorado, elige un modelo con referencias de contenido.",
  });
  return refs.map((ref) => ({ ...ref, scope: "visual style only: palette, texture and grade" }));
}

export function plateIssues(ctx: PromptContext): Issue[] {
  const { shot, project } = ctx;
  const issues: Issue[] = [];
  for (const asset of byKind(ctx, "location")) {
    const { fallback } = resolveLocationView(project, shot, asset);
    if (!fallback) continue;
    const message = fallback === "selection" ? "La vista elegida falta, no está verificada o usa otra luz. Revisa la plancha alternativa." :
      fallback === "reverse" ? "Falta el contraplano. Revisa los hitos de la vista alternativa." :
      "La referencia disponible usa otra luz. Revisa el resultado frente al estado del plano.";
    issues.push({ rule: "plate-" + fallback + "-fallback", severity: "warning", source: "biblia §3", message: asset.name + " · " + message });
  }
  if (unexplainedAxisCrossing(project, shot, ctx.assets)) issues.push({
    rule: "axis-crossing", severity: "warning", source: "continuidad espacial",
    message: "La cámara cruza el eje del plano anterior. Revisa miradas y dirección o indica por qué cambia.",
  });
  return issues;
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
