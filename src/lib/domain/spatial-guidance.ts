/**
 * Spatial guidance fingerprints, freshness and scoping. Guidance renders are
 * optional schematic references: they never replace canonical location, set,
 * character or prop references. Every fingerprint is pure and shared by the
 * browser (staleness badge) and the server (quote/compile/freshness).
 */
import type { Asset, Project, Resource, Shot } from "./types";
import { resolveEffectiveSpatial, type ResolvedSpatial } from "./spatial-scene";
import { sceneHash } from "./spatial-proxy";
import { stableHash } from "./spatial-math";
import type { ImageModel, VideoModel } from "@/lib/providers/catalog";

export type SpatialConditioning = "image-guide" | "depth" | "segmentation" | "pose";

export interface GuidanceFingerprint {
  sceneHash: string;
  cameraHash: string;
  blockingHash: string;
  lightState: string;
  aspect: string;
  canRender: boolean;
  resolved?: ResolvedSpatial;
}

export function guidanceFingerprint(
  project: Project,
  shot: Shot,
  assets: Record<string, Asset>,
  options: { aspect?: string } = {},
): GuidanceFingerprint | undefined {
  const resolved = resolveEffectiveSpatial(project, shot, assets, { aspect: options.aspect ?? project.settings.aspect, apply: false });
  if (!resolved) return undefined;
  const aspect = options.aspect ?? project.settings.aspect;
  const lightState = shot.lightState?.trim() ?? "";
  const camera = resolved.camera;
  const cameraHash = stableHash({
    camera: camera ? {
      positionM: camera.positionM, targetM: camera.targetM, focalLengthMm: camera.focalLengthMm,
      sensorWidthMm: camera.sensorWidthMm, rollDeg: camera.rollDeg ?? 0,
    } : null,
    path: shot.blocking?.camera?.path ?? [],
    aspect,
  });
  const pose = (entry: ResolvedSpatial["before"][number]) => ({
    assetId: entry.assetId, positionM: entry.positionM, yawDeg: entry.yawDeg ?? null,
    facing: entry.facing ?? null, lookAt: entry.lookAt ?? null, pose: entry.pose ?? null,
    dimensionsM: entry.proxy?.dimensionsM ?? null,
  });
  const blockingHash = stableHash({ ...(shot.motion ? { motion: shot.motion, duration: shot.duration } : {}), before: resolved.before.map(pose), after: resolved.after.map(pose) });
  return {
    sceneHash: sceneHash(resolved.scene),
    cameraHash,
    blockingHash,
    lightState,
    aspect,
    canRender: !!camera,
    resolved,
  };
}

export interface GuidanceStatus {
  fingerprint?: GuidanceFingerprint;
  fresh?: Resource;
  stale: Resource[];
  reason?: "off" | "no-location" | "no-camera" | "missing" | "stale";
}

export function guidanceStatus(
  project: Project,
  shot: Shot,
  assets: Record<string, Asset>,
  options: { aspect?: string; kind?: "rgb" | "plate" | "depth" | "segmentation" | "placement" } = {},
): GuidanceStatus {
  const kind = options.kind ?? "rgb";
  const fingerprint = guidanceFingerprint(project, shot, assets, options);
  if (!fingerprint) return { stale: [], reason: "no-location" };
  const all = (project.resources ?? []).filter((resource) => resource.spatialGuidance?.shotId === shot.id && resource.spatialGuidance.kind === kind);
  if (shot.spatialGuidance?.mode === "off") return { fingerprint, stale: all, reason: "off" };
  const matches = (resource: Resource) => {
    const meta = resource.spatialGuidance!;
    return meta.shotId === shot.id && meta.kind === kind &&
      meta.sceneHash === fingerprint.sceneHash && meta.cameraHash === fingerprint.cameraHash &&
      meta.blockingHash === fingerprint.blockingHash &&
      (meta.lightState ?? "") === fingerprint.lightState && meta.aspect === fingerprint.aspect;
  };
  const explicit = shot.spatialGuidance?.resourceId ? all.find((resource) => resource.id === shot.spatialGuidance?.resourceId) : undefined;
  const fresh = explicit ? (matches(explicit) ? explicit : undefined) : [...all].reverse().find(matches);
  const stale = all.filter((resource) => resource !== fresh);
  if (fresh) return { fingerprint, fresh, stale };
  return { fingerprint, stale, reason: !fingerprint.canRender ? "no-camera" : all.length ? "stale" : "missing" };
}

export const SPATIAL_GUIDE_SCOPE =
  "camera-specific spatial layout guide — defines only the camera position, height, lens, horizon, perspective and the relative scale and placement of figures and objects in this frame. Never copy its greybox surfaces, primitive shapes, placeholder faces or bodies, flat colours, flat lighting or schematic style; the real place, light, faces, wardrobe and object designs come only from the canonical references and the text";

export const SPATIAL_GUIDE_BLOCK =
  "SPATIAL GUIDE — CRITICAL: the attached spatial layout guide is a blocking diagram, never a picture. Take from it only the camera height, lens, horizon, perspective and the relative size and position of figures and objects in the frame. Never reproduce its greybox materials, primitive shapes, placeholder faces or bodies, flat lighting, flat colours or schematic style. The real location and its light come only from the location reference and the text; identity, wardrobe and object designs come only from their canonical references. If the guide and a canonical reference disagree about materials, light or identity, the canonical reference wins.";

export const SPATIAL_SET_GUIDE_BLOCK =
  "SPATIAL GUIDE — CRITICAL: the attached spatial layout guide is a blocking diagram of the empty place from this camera. Take from it only the camera position, height, lens, horizon, perspective, architectural layout and scale. Never reproduce its greybox materials, primitive shapes, flat lighting, flat colours or schematic style. The real place, architecture, materials, colours and light come only from the canonical location reference and the text.";

/** Capability gate: only send an image guide to models that declare content-reference support. */
export function imageModelAcceptsSpatialGuide(model?: ImageModel | null): boolean {
  if (!model) return false;
  const declared = model.spatialConditioning ?? (model.refsField === "image_urls" && model.maxRefs > 0 ? ["image-guide"] : []);
  return declared.includes("image-guide");
}

export function videoModelAcceptsSpatialGuide(model?: VideoModel | null): boolean {
  if (!model) return false;
  const declared = model.spatialConditioning ?? (model.maxRefImages > 0 ? ["image-guide"] : []);
  return declared.includes("image-guide");
}

export function imageModelSupportsSpatialMode(model: ImageModel | null | undefined, mode: SpatialConditioning): boolean {
  if (!model) return false;
  const declared = model.spatialConditioning ?? (model.refsField === "image_urls" && model.maxRefs > 0 ? ["image-guide"] : []);
  return declared.includes(mode);
}
