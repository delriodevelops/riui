import type { Project, SpatialAnchor, SpatialLightingState, SpatialPrimitive, SpatialProvenance, SpatialScene, Vec3, VirtualCamera } from "@/lib/domain/types";
import { planSvg, type ResolvedCamera, type ResolvedEntity } from "@/lib/domain/spatial-scene";
import { cameraAzimuthFrom as mathAzimuthFrom, stableHash } from "@/lib/domain/spatial-math";

/**
 * Optional spatial environment provider contract. RIUI does not require a 3D
 * engine, Python, CUDA or a dedicated GPU to run its standard workflow: the
 * built-in proxy renders schematic plans and deterministic primitives from the
 * same data used by prompts and validators. Heavier providers (monocular depth,
 * metric geometry, reconstruction, novel view synthesis, object meshes) plug in
 * through this contract and declare their capabilities, license and hardware.
 */
export interface SpatialCapabilities {
  /** Schematic or rendered plates. */
  plates: boolean;
  /** Relative or metric depth estimation from an image. */
  depth: boolean;
  /** Point maps / 3D points per pixel. */
  pointMap: boolean;
  /** Surface normals. */
  normals: boolean;
  /** Camera pose / intrinsics estimation. */
  cameraEstimate: boolean;
  /** Scene reconstruction (multi-view or monocular). */
  reconstruction: boolean;
  /** Individual object reconstruction. */
  objectReconstruction: boolean;
  /** Novel-view synthesis (for example Gaussian splats). */
  novelView: boolean;
  /** Segmentation / matte masks. */
  segmentation: boolean;
  /** Export scene geometry (JSON, GLB, OBJ...). */
  geometryExport: boolean;
  /** Camera pose estimation alias kept for older callers. */
  pose: boolean;
  /** True when output is a schematic preview, not a photoreal plate. */
  schematic: boolean;
}

export interface SpatialProviderInfo {
  /** SPDX id or short license name shown in UI/docs. */
  license: string;
  /** Research-only providers must not be used for production conditioning. */
  licenseClass: "commercial" | "research-only";
  provenance: SpatialProvenance;
  requirements: {
    python: boolean;
    accelerator: "none" | "cpu" | "gpu";
    minVramMb?: number;
    note?: string;
  };
}

export interface SpatialImageRequest {
  /** Local media id, when the image is already in the project. */
  mediaId?: string;
  /** Image bytes (PNG/JPEG/WebP). */
  bytes?: Uint8Array;
  mime?: string;
  /** Shortest side resize target for local inference. */
  inputSize?: number;
}

export interface DepthStats {
  min: number;
  max: number;
  mean: number;
}

export interface DepthResult {
  providerId: string;
  model: string;
  format: "png";
  /** Grayscale PNG encoded in memory. */
  data: Uint8Array;
  mime: "image/png";
  width: number;
  height: number;
  inputWidth: number;
  inputHeight: number;
  /** Relative inverse depth: brighter means closer. No metric scale. */
  depthKind: "relative-inverse";
  stats: DepthStats;
  provenance: "estimated";
  confidence: "estimated";
  limitations: string[];
}

export interface SpatialCameraEstimate {
  fovDeg?: number;
  focalLengthMm?: number;
  provenance: "estimated";
  confidence: "estimated";
  limitations: string[];
}

export interface SpatialMultiImageRequest {
  images: SpatialImageRequest[];
}

export interface SceneReconstructionResult {
  providerId: string;
  model: string;
  geometry: SpatialPrimitive[];
  cameras?: { positionM: Vec3; targetM: Vec3; focalLengthMm?: number }[];
  provenance: "reconstructed" | "estimated";
  confidence: "verified" | "estimated";
  limitations: string[];
}

export interface ObjectReconstructionResult {
  providerId: string;
  model: string;
  format: "glb" | "obj" | "json";
  data: Uint8Array;
  dimensionsM?: Vec3;
  provenance: "reconstructed" | "estimated";
  confidence: "estimated";
  limitations: string[];
}

export interface SpatialRenderRequest {
  scene: SpatialScene;
  camera?: ResolvedCamera;
  before?: ResolvedEntity[];
  after?: ResolvedEntity[];
  lightState?: string;
  aspect?: string;
  width?: number;
  height?: number;
}

export interface SpatialRenderResult {
  format: "svg" | "png" | "exr" | "json";
  data: string | Uint8Array;
  mime: string;
  depth?: boolean;
  pose?: boolean;
  /** Never presented as a calibrated probability. */
  confidence: "schematic" | "estimated" | "verified";
  limitations: string[];
}

export interface SpatialGeometryRequest {
  scene: SpatialScene;
  format?: "json";
}

export interface SpatialGeometryResult {
  format: "json";
  data: string;
  mime: "application/json";
  confidence: "schematic" | "estimated" | "verified";
  limitations: string[];
}

/** One video or photo of a room handed to a reconstruction provider. */
export interface SpatialRoomSource {
  mediaId: string;
  kind: "video" | "image";
  mime: string;
  /** Original file name when known (AHA-3D keeps it for the run folder). */
  filename?: string;
  /** File bytes; providers that call an external bridge encode them as needed. */
  bytes: Uint8Array;
}

export type SpatialRoomMode = "minimum" | "full";

export interface SpatialRoomRequest {
  assetId: string;
  sources: SpatialRoomSource[];
  /** AHA-3D Minimum Mode (~30 min) or the full geometry + appearance pipeline (~1–1.5 h). */
  mode?: SpatialRoomMode;
  rounds?: number;
  shellStage?: boolean;
}

/** A file produced by a reconstruction (Blender scene, standalone viewer, cameras JSON…). */
export interface SpatialRoomArtifact {
  kind: "blend" | "viewer-html" | "cameras-json" | "glb" | "obj" | "texture" | "other";
  filename: string;
  mime: string;
  bytes: Uint8Array;
}

/**
 * Result of a room reconstruction already mapped to RIUI's coordinate convention
 * (metres, +X right, +Y up, +Z toward the master camera). Every primitive and
 * camera carries the provenance the provider actually proved: a real pipeline
 * may declare "reconstructed", a mock must only declare "estimated".
 */
export interface SpatialRoomReconstructionResult {
  providerId: string;
  model: string;
  anchors: SpatialAnchor[];
  geometry: SpatialPrimitive[];
  cameras: VirtualCamera[];
  lightingStates?: SpatialLightingState[];
  unobserved?: { id: string; label: string; reason: string }[];
  artifacts: SpatialRoomArtifact[];
  provenance: "reconstructed" | "estimated";
  confidence: "verified" | "estimated";
  limitations: string[];
  license: string;
  mode: SpatialRoomMode;
  notes?: string;
}

export interface SpatialProvider {
  id: string;
  label: string;
  info: SpatialProviderInfo;
  available(): boolean;
  probe?(): Promise<boolean>;
  capabilities: SpatialCapabilities;
  estimateDepth?(req: SpatialImageRequest): Promise<DepthResult>;
  estimateCamera?(req: SpatialImageRequest): Promise<SpatialCameraEstimate>;
  reconstructScene?(req: SpatialMultiImageRequest): Promise<SceneReconstructionResult>;
  /** Room reconstruction from a video or photo set (AHA-3D contract). */
  reconstructRoom?(req: SpatialRoomRequest): Promise<SpatialRoomReconstructionResult>;
  reconstructObject?(req: SpatialImageRequest): Promise<ObjectReconstructionResult>;
  renderView?(req: SpatialRenderRequest): Promise<SpatialRenderResult>;
  exportGeometry?(req: SpatialGeometryRequest): Promise<SpatialGeometryResult>;
}

/** Lightweight built-in provider: deterministic plan/frustum schematic, no depth or pose. */
export const proxySpatialProvider: SpatialProvider & {
  renderView: NonNullable<SpatialProvider["renderView"]>;
  exportGeometry: NonNullable<SpatialProvider["exportGeometry"]>;
} = {
  id: "proxy-plan",
  label: "Planta y cámara virtual (esquema)",
  info: {
    license: "Built-in deterministic proxy",
    licenseClass: "commercial",
    provenance: "estimated",
    requirements: { python: false, accelerator: "none", note: "Pure TypeScript, no model weights." },
  },
  available: () => true,
  capabilities: {
    plates: true, depth: false, pointMap: false, normals: false, cameraEstimate: false,
    reconstruction: false, objectReconstruction: false, novelView: false, segmentation: false,
    geometryExport: true, pose: false, schematic: true,
  },
  async renderView(request) {
    const svg = planSvg(request.scene, { camera: request.camera, before: request.before, after: request.after }, {
      width: request.width ?? 640,
      height: request.height ?? 420,
    });
    return {
      format: "svg",
      data: svg,
      mime: "image/svg+xml",
      confidence: "schematic",
      limitations: [
        "Esquema cenital: no tiene perspectiva fotorrealista ni oclusión.",
        "No exporta profundidad ni pose; esos datos requieren un proveedor compatible.",
      ],
    };
  },
  async exportGeometry(request) {
    const scene = request.scene;
    const payload = {
      schema: "riui-spatial-geometry/1",
      assetId: scene.assetId,
      coordinateSystem: scene.coordinateSystem,
      provenance: scene.provider?.mode === "proxy" || !scene.geometry?.length ? "estimated" : "mixed",
      primitives: scene.geometry ?? [],
      anchors: scene.anchors,
      limitations: ["Geometría esquemática derivada de la descripción, el mapa o anclas declaradas; no es una reconstrucción fotogramétrica."],
    };
    return {
      format: "json",
      data: JSON.stringify(payload, null, 2),
      mime: "application/json",
      confidence: "schematic",
      limitations: payload.limitations,
    };
  },
};

/** Cache key for provider results, stable across server restarts. */
export function spatialCacheKey(providerId: string, sourceMediaId: string, params: Record<string, unknown>): string {
  return stableHash({ providerId, sourceMediaId, params });
}

/** Distance/azimuth helper reused by providers and tests. */
export function cameraAzimuthFrom(origin: Vec3, target: Vec3): number {
  return mathAzimuthFrom(origin, target);
}

/** Providers available without dynamic imports (always safe to import from the browser). */
export const SPATIAL_PROVIDERS: SpatialProvider[] = [proxySpatialProvider];
export const getSpatialProvider = (id: string) => SPATIAL_PROVIDERS.find((entry) => entry.id === id);

export type SpatialProjectContext = Pick<Project, "id" | "assetIds">;
