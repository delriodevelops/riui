/**
 * Merge a room reconstruction (AHA-3D or another provider) into the persistent
 * location plan. Pure and deterministic so both the orchestrator and tests use
 * the same rules: manual anchors the user already placed are kept, provider
 * geometry replaces the previous geometry, and provenance/confidence travel
 * untouched from the provider (a mock never becomes "reconstructed").
 */
import type {
  SpatialAnchor,
  SpatialLightingState,
  SpatialPrimitive,
  SpatialReconstructionRef,
  SpatialScene,
  VirtualCamera,
} from "./types";
import type { SpatialRoomReconstructionResult } from "@/lib/providers/spatial";
import { normalizeSpatialScene } from "./spatial-proxy";
import { isVec3, validSpatialPrimitive, validVirtualCamera } from "./spatial-scene";

export const MAX_SCENE_ANCHORS = 60;
export const MAX_SCENE_GEOMETRY = 200;
export const MAX_SCENE_CAMERAS = 30;

export interface MergeReconstructionInput {
  assetId: string;
  existing?: SpatialScene;
  result: SpatialRoomReconstructionResult;
  providerMode: "local" | "external";
  reconstruction: SpatialReconstructionRef;
  updatedAt: string;
  fallbackLighting?: SpatialLightingState[];
}

export function applyRoomReconstruction(input: MergeReconstructionInput): SpatialScene {
  const { result, existing } = input;
  const base = existing ? normalizeSpatialScene(existing, input.fallbackLighting) : undefined;

  // Keep manual anchors the user placed, then add/replace provider anchors by id.
  const anchors = new Map<string, SpatialAnchor>();
  for (const anchor of base?.anchors ?? []) {
    if (anchor.provenance === "manual") anchors.set(anchor.id, anchor);
  }
  for (const anchor of result.anchors) {
    if (!anchor.id.trim() || !anchor.label.trim()) continue;
    if (!isVec3(anchor.positionM) || anchor.positionM.some((v) => Math.abs(v) > 500)) continue;
    anchors.set(anchor.id, {
      ...anchor,
      provenance: anchor.provenance ?? result.provenance,
      confidence: anchor.confidence ?? result.confidence,
      source: anchor.source ?? result.providerId,
    });
    if (anchors.size >= MAX_SCENE_ANCHORS) break;
  }

  const geometry: SpatialPrimitive[] = [];
  const geometryIds = new Set<string>();
  for (const primitive of result.geometry) {
    if (!primitive.id.trim() || geometryIds.has(primitive.id)) continue;
    if (!validSpatialPrimitive(primitive, { assetId: input.assetId, anchors: [], geometry })) continue;
    geometryIds.add(primitive.id);
    geometry.push(primitive);
    if (geometry.length >= MAX_SCENE_GEOMETRY) break;
  }

  const cameras = new Map<string, VirtualCamera>();
  for (const camera of base?.cameras ?? []) cameras.set(camera.id, camera);
  for (const camera of result.cameras) {
    if (!validVirtualCamera(camera)) continue;
    if (!cameras.has(camera.id) && cameras.size >= MAX_SCENE_CAMERAS) continue;
    cameras.set(camera.id, camera);
  }

  return {
    schemaVersion: 2,
    assetId: input.assetId,
    coordinateSystem: base?.coordinateSystem,
    anchors: [...anchors.values()],
    geometry,
    cameras: [...cameras.values()],
    lightingStates: result.lightingStates?.length
      ? result.lightingStates
      : base?.lightingStates ?? input.fallbackLighting ?? [],
    subjects: base?.subjects ?? [],
    unobserved: result.unobserved ?? base?.unobserved,
    provider: {
      id: result.providerId,
      model: result.model,
      license: result.license,
      mode: input.providerMode,
      generatedAt: input.updatedAt,
    },
    reconstruction: input.reconstruction,
    notes: result.notes ?? base?.notes,
    updatedAt: input.updatedAt,
  };
}
