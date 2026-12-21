import { resolveLocationView, unexplainedAxisCrossing } from '@/lib/domain/spatial';
import { sideMap } from "@/lib/domain/directions";
import { setObjects } from "@/lib/domain/set-objects";
import { resolveEffectiveSpatial, type ResolvedSpatial } from "@/lib/domain/spatial-scene";
import { shortestAngleDelta } from "@/lib/domain/spatial-math";
import { guidanceStatus, SPATIAL_GUIDE_SCOPE } from "@/lib/domain/spatial-guidance";
import { plateFor, type Asset, type AssetRef, type Project, type Shot } from "@/lib/domain/types";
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
  /** Start frame inherited from the previous shot's final frame (shot.chainFromPrevious). */
  chainStartFrame?: string;
  /** Keyframe media id of the shot this one edits, when shot.editOf is set. */
  editBaseMediaId?: string;
  /** The shot's approved empty set (shot.set), when it is done: the keyframe adds the cast to it. */
  setMediaId?: string;
  /** Approved state from another shot. Reframe it for this camera. */
  sharedSetShotId?: string;
  siteStateKey?: string;
  /** Final frame media id of the shot, when one is attached. */
  endFrame?: string;
  /** References brought in by @mentions of other shots or loose resources (see mentions.ts). */
  extraRefs?: RefSlot[];
  /** @mentions that point at nothing in the project. */
  unresolvedMentions?: string[];
  continuity?: ReturnType<typeof continuityAt>;
  placementBeat?: "before" | "during" | "after";
  /** Resolved blocking, virtual camera and depth layers when the location has a spatial plan. */
  spatial?: ResolvedSpatial;
  /** Fresh camera-specific guidance render for this shot, when one exists. */
  spatialGuide?: RefSlot;
  /** Set by each compiler from the chosen model's declared capabilities. */
  spatialGuideEnabled?: boolean;
  /** `@videoN` tag when a performance transfer reference was attached to this video take. */
  performanceVideoTag?: string;
  referenceIssues?: Issue[];
  appearanceIssues?: Issue[];
  repair?: import("@/lib/domain/types").ShotRepair;
  maxImageRefs?: number;
  styleImageRefs?: boolean;
}

/** One attached image, in the order the prompt refers to it. */
export interface RefSlot {
  mediaId: string;
  role: AssetRef["role"] | "edit-base" | "set" | "extra" | "spatial-guide";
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

/** True when this asset travels as an attached reference image in the prompt. */
export const hasAssetReference = (refs: RefSlot[], assetId: string) =>
  refs.some((ref) => ref.assetId === assetId);

/** Present characters and the place/facing/gaze state written for this shot, anchored to the place. */
export const castStateLines = (ctx: PromptContext) =>
  byKind(ctx, "character")
    .filter((a) => ctx.shot.propStates[a.id]?.trim())
    .map((a) => `${handleOf(a)}: ${ctx.shot.propStates[a.id].trim().replace(/\.$/, "")}.`);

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
      scope: ctx.sharedSetShotId
        ? "prepared location with its objects already in place. Preserve their contact points and scale, reframe for this camera"
        : "the set of this shot, already framed by the camera: keep it exactly — the place, every object in it, the camera position, the lens, the framing, the light and the grade; only the people and objects described are added",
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
    const viewLabel = ref?.role === "reverse" ? "reverse view" : ctx.shot.view === "reverse" ? "master view (there is no reverse plate: this image shows the opposite side, so left and right must be mirrored to match the shot's reverse camera)" : "master view";
    if (ref) add(a, ref, `${handleOf(a)}, ${viewLabel} — geography, materials, colours and light direction only. Its camera position and framing are never reproduced, and its emptiness is not inherited: people and objects of this shot are placed as described. ${verified?.landmarks ? "Verified landmarks: " + verified.landmarks : ""}`);
  }
  for (const a of byKind(ctx, "prop")) {
    if (onSet && ctx.siteStateKey && (ctx.sharedSetShotId || ctx.shot.set?.params?.siteStateKey === ctx.siteStateKey)
      && setObjects(ctx).some(object => object.id === a.id)) continue;
    const ref = a.refs.find((r) => r.role === "object");
    if (ref) add(a, ref, `${handleOf(a)} — 100% this design. Not used: the grey backdrop or any duplicated panel. This image carries no size${a.scale ? "; the size is the one written for it" : ""}`);
  }
  // Optional spatial guidance render: complementary, never a replacement for canonical references.
  if (ctx.spatialGuideEnabled && ctx.spatialGuide && !slots.some((slot) => slot.role === "spatial-guide")) {
    slots.push({ ...ctx.spatialGuide, role: "spatial-guide", scope: SPATIAL_GUIDE_SCOPE });
  }
  for (const a of byKind(ctx, "style")) {
    const ref = a.refs.find((r) => r.role === "style");
    if (ref) add(a, ref, "look and grade only — colour, contrast, grain. Not used: its content or composition");
  }
  for (const r of ctx.extraRefs ?? []) slots.push(r);
  return slots;
}

/** Preserve skill order within the chosen references. Optional guide, style and extras yield first. */
export function fitImageRefs(slots: RefSlot[], limit: number, issues?: Issue[]): RefSlot[] {
  const optional = (slot: RefSlot) => slot.role === "style" || slot.role === "extra" || slot.role === "spatial-guide";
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
    message: "Seedream 5.5 usa cada @image como guía visual, no como imagen para copiar: conserva el diseño y el acabado de la referencia. El encuadre y las posiciones se construyen desde el texto del plano; revisa el resultado antes de aprobarlo.",
  });
  return refs.map((ref) => {
    const scope = ref.role === "sheet" || ref.role === "face" || ref.role === "outfit"
      ? "guide for this character's visual design only — face, hair and outfit follow the attached reference unchanged; never redesign or recolour them. Do not copy its pose, crop, panel layout or background"
      : ref.role === "set"
        ? "prepared set, including the objects already placed there. Use its materials, colours and light. Reconstruct the camera and occupied surfaces from the written layout"
      : (ref.role === "plate" || ref.role === "reverse") && setObjects(ctx).length
        ? "site materials, colours and light before installation. Use the specified camera and place the objects on the existing surfaces, covering the occupied areas"
      : ref.role === "plate" || ref.role === "reverse"
        ? "guide for the location's visual style only: palette, materials and light quality. Do not copy its camera, framing or arrangement"
        : ref.role === "object"
          ? "this is the visual reference for this object. Preserve its appearance. Its position and state are specified in the shot"
          : ref.role === "style"
            ? "guide for palette, contrast, texture and grade only. Do not copy its content or composition"
            : "guide for visual style only: palette, texture and grade. Do not copy its content, camera or composition";
    return { ...ref, scope };
  });
}

export function plateIssues(ctx: PromptContext): Issue[] {
  const { shot, project } = ctx;
  const issues: Issue[] = [];
  for (const asset of byKind(ctx, "location")) {
    const { ref, fallback, verified } = resolveLocationView(project, shot, asset);
    if (verified?.landmarks && /\b(?:screen|frame)[- ](?:left|right)\b/i.test(shot.camera)) {
      const requested = sideMap({ geography: shot.camera, rules: [] }).master ?? {};
      const landmarks = sideMap({ geography: verified.landmarks, rules: [] });
      const known = landmarks[verified.view] ?? landmarks.master ?? {};
      if (Object.keys(requested).some(key => known[key] && known[key] !== requested[key])) {
        issues.push({ rule: "plate-camera-side", severity: "warning", source: "espacio (vistas verificadas)",
          message: `«${verified.name}» sitúa elementos en el lado opuesto al que pide la cámara. Comprueba la vista del lugar antes de generar.` });
      }
    }
    if (!ref && !fallback) {
      issues.push({ rule: "location-without-plate", severity: "warning", source: "biblia §3", message: `«${asset.name}» no tiene plancha ni contraplano: el lugar se inventará desde el texto y no se parecerá entre planos. Genera primero la plancha del lugar en Recursos.` });
      continue;
    }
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
  if (shot.view === "reverse") {
    for (const asset of byKind(ctx, "location")) {
      const { ref } = resolveLocationView(project, shot, asset);
      if (!ref || ref.role !== "reverse") continue;
      const master = plateFor(asset, "master");
      if (!master?.mediaId) continue;
      const verifiedView = project.spatialViews?.some((view) => view.verified && view.assetId === asset.id && view.mediaId === ref.mediaId && view.view === "reverse");
      if (verifiedView || ref.derivedFrom === master.mediaId) continue;
      issues.push({
        rule: "reverse-provenance", severity: "warning", source: "biblia §3",
        message: asset.name + " · el contraplano no consta como hecho desde la plancha principal: si se generó o subió por separado, el sitio puede no coincidir. Regenéralo desde la ranura Contraplano (edita la plancha) o verifica sus hitos en Vistas verificadas.",
      });
    }
  }
  for (const issue of ctx.spatial?.issues ?? []) issues.push({
    rule: issue.rule, severity: issue.severity, source: "espacio (plan del lugar)", message: issue.message,
  });

  // Even without a saved spatial scene, deterministic proxy checks can warn about
  // concrete contradictions (scale text vs proxy, collisions, teleports). Only
  // warnings are surfaced in compile issues; the full detail lives in the spatial panel.
  if (!ctx.spatial) {
    const effective = resolveEffectiveSpatial(project, shot, ctx.assets, { aspect: project.settings.aspect });
    for (const issue of effective?.issues ?? []) {
      if (issue.severity !== "warning" || !["spatial-scale-mismatch", "spatial-character-floating", "spatial-out-of-bounds", "spatial-obstacle-overlap", "spatial-collision", "blocking-teleport", "spatial-axis-continuity", "spatial-view-incompatible"].includes(issue.rule)) continue;
      issues.push({
        rule: issue.rule, severity: "warning", source: "espacio (proxy estimado)", message: issue.message,
        ...(issue.fix ? { match: issue.fix } : {}),
      });
    }
  }

  // Multi-view references: detect incompatible views before combining them.
  const cameraAz = ctx.spatial?.camera?.azimuth ?? shot.cameraAzimuth;
  const sweepRefs: { angle: number; assetId: string; label: string }[] = [];
  for (const ref of ctx.extraRefs ?? []) {
    const resource = project.resources.find((entry) => entry.mediaId === ref.mediaId);
    if (resource?.sweep) sweepRefs.push({ angle: resource.sweep.angle, assetId: resource.sweep.assetId, label: ref.label ?? resource.name });
  }
  for (const asset of byKind(ctx, "location")) {
    const { verified } = resolveLocationView(project, shot, asset);
    if (cameraAz === undefined || verified?.azimuth === undefined) continue;
    if (shortestAngleDelta(cameraAz, verified.azimuth) > 75) {
      issues.push({
        rule: "spatial-view-incompatible", severity: "warning", source: "espacio (vistas verificadas)",
        message: `${asset.name} · la vista verificada «${verified.name}» (${Math.round(verified.azimuth)}°) no encaja con la orientación de cámara (${Math.round(cameraAz)}°).`,
      });
    }
    for (const sweep of sweepRefs.filter((entry) => entry.assetId === asset.id)) {
      if (shortestAngleDelta(verified.azimuth, sweep.angle) > 75) {
        issues.push({
          rule: "spatial-multiview-incompatible", severity: "warning", source: "espacio (vistas verificadas)",
          message: `${asset.name} · se combinan la vista «${verified.name}» (${Math.round(verified.azimuth)}°) y la referencia ${sweep.label} (${Math.round(sweep.angle)}°), demasiado separadas para el mismo encuadre.`,
        });
      }
    }
  }
  for (let i = 0; i < sweepRefs.length; i++) {
    for (let j = i + 1; j < sweepRefs.length; j++) {
      if (sweepRefs[i].assetId !== sweepRefs[j].assetId) continue;
      if (shortestAngleDelta(sweepRefs[i].angle, sweepRefs[j].angle) > 120) {
        issues.push({
          rule: "spatial-multiview-incompatible", severity: "warning", source: "espacio (vistas verificadas)",
          message: `Se combinan referencias del mismo lugar a ${Math.round(sweepRefs[i].angle)}° y ${Math.round(sweepRefs[j].angle)}°; comprueba que no se contradicen antes de generar.`,
        });
      }
    }
  }
  return issues;
}

/** Tell the user when a rendered guide was dropped because its inputs changed. */
export function spatialGuidanceIssue(ctx: PromptContext): Issue[] {
  if (!ctx.spatialGuideEnabled) return [];
  const guidance = guidanceStatus(ctx.project, ctx.shot, ctx.assets, { aspect: ctx.project.settings.aspect });
  if (guidance.reason !== "stale" || ctx.shot.spatialGuidance?.mode === "off") return [];
  return [{
    rule: "spatial-guide-stale", severity: "warning", source: "espacio (guía de encuadre)",
    message: "La guía espacial de este plano está desactualizada porque cambió la cámara, el bloqueo, la luz o el lugar. Vuelve a generarla en «Encuadre espacial»; mientras tanto no se adjunta.",
  }];
}

/** Keep the specified silhouette without inventing a bun, braid or ponytail. */
export function hairstyleLock(a: Asset): string {
  if (a.kind !== "character") return "";
  const text = [a.description, ...a.locks].join(". ");
  if (/\b(?:hair (?:worn )?(?:loose|down)|(?:pelo|cabello) suelto|(?:not|never) (?:tied|pulled) back|half[- ]up)\b/i.test(text)) return "";
  return /\b(?:hair (?:is |worn )?(?:tied|pulled|pinned|swept|gathered) (?:back|up)|(?:pelo|cabello) recogido)\b/i.test(text)
    ? "When visible, keep all hair gathered and secured behind the head, clear of the face and shoulders."
    : "";
}

/** Asset text that travels into every prompt the asset appears in WITHOUT an attached reference. */
export function assetLine(a: Asset, state?: string): string {
  const parts = [a.description.trim()];
  const hairstyle = hairstyleLock(a);
  if (hairstyle) parts.push(hairstyle);
  if (a.scale) parts.push(`Size: ${a.scale.trim().replace(/\.?$/, ".")}`);
  if (a.locks.length) parts.push(a.locks.map((l) => l.replace(/\.?$/, ".")).join(" "));
  if (state) parts.push(`In this shot: ${state.replace(/\.?$/, ".")}`);
  return parts.filter(Boolean).join(" ");
}

/**
 * Asset text when its look already travels in an attached reference: a short
 * handle, scale (a reference image carries no size), short locks and the shot
 * state. Never the full description: repeating what the image already shows
 * makes the model redraw the reference and transform it.
 */
export function referencedAssetLine(a: Asset, state?: string): string {
  const rest: string[] = [];
  if (a.scale) rest.push(`Size: ${a.scale.trim().replace(/\.?$/, ".")}`);
  const hairstyle = hairstyleLock(a);
  if (hairstyle) rest.push(hairstyle);
  if (a.locks.length) rest.push(a.locks.map((l) => l.replace(/\.?$/, ".")).join(" "));
  if (state) rest.push(`In this shot: ${state.replace(/\.?$/, ".")}`);
  const handle = a.handle || `the ${a.kind}`;
  const line = rest.length ? `${handle}. ${rest.join(" ")}` : handle;
  return line.endsWith(".") ? line : `${line}.`;
}

export const sentence = (s: string) => s.trim().replace(/\s+/g, " ").replace(/([^.!?:])$/, "$1.");
export const joinParas = (...paras: (string | false | undefined | null)[]) =>
  paras.filter((p): p is string => !!p && p.trim().length > 0).join("\n\n");
