import "server-only";
import { z } from "zod";
import type {
  SpatialAnchor,
  SpatialLightingState,
  SpatialPrimitive,
  VirtualCamera,
} from "@/lib/domain/types";
import type {
  SpatialProvider,
  SpatialRoomArtifact,
  SpatialRoomReconstructionResult,
  SpatialRoomRequest,
} from "./spatial";

/**
 * Optional AHA-3D room reconstruction provider (github.com/KevinXu02/aha-3d,
 * Apache-2.0). AHA-3D turns a room video or photo set into an editable Blender
 * scene, fitted lighting and an optional standalone WebGL viewer. It needs
 * Linux/WSL2, Python 3.11+, Blender 5.x, an NVIDIA CUDA GPU, SAM3 and the Codex
 * CLI, which is why RIUI never runs it in-process: this adapter talks to a
 * small HTTP bridge on that machine (see docs/AHA3D_INTEGRATION.md). The
 * bridge returns the room already mapped to RIUI's coordinate convention.
 *
 * Without RIUI_AHA3D_URL the provider reports unavailable and RIUI keeps
 * working with the built-in proxy and the contract mock.
 */

export const AHA3D_PROVIDER_ID = "aha-3d";

export const AHA3D_META = {
  id: AHA3D_PROVIDER_ID,
  repo: "https://github.com/KevinXu02/aha-3d",
  license: "Apache-2.0",
  licenseClass: "commercial" as const,
  bridgeSchema: "riui-aha3d-request/1",
  responseSchema: "riui-aha3d-response/1",
} as const;

export const AHA3D_LIMITATIONS = [
  "La reconstrucción procede de un vídeo o fotos: las zonas no observadas y los objetos pequeños siguen siendo estimados o inexistentes.",
  "La geometría y las cámaras importadas son una ayuda espacial de RIUI; nunca sustituyen la plancha, el decorado, la cara, el vestuario o el atrezo canónicos.",
  "La luz ajustada por AHA-3D es una aproximación editable en Blender, no una medición fotométrica verificada.",
];

export function aha3dEnabled(): boolean {
  return process.env.RIUI_AHA3D_ENABLED?.trim().toLowerCase() !== "off";
}

export function aha3dUrl(): string {
  return (process.env.RIUI_AHA3D_URL ?? "").trim().replace(/\/+$/, "");
}

export function aha3dToken(): string {
  return (process.env.RIUI_AHA3D_TOKEN ?? "").trim();
}

const Vec3Schema = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);

const AnchorSchema = z.object({
  id: z.string().min(1).max(60),
  label: z.string().min(1).max(80),
  positionM: Vec3Schema,
  description: z.string().max(300).optional(),
  provenance: z.enum(["reconstructed", "estimated", "manual", "unobserved"]).optional(),
  confidence: z.enum(["verified", "estimated", "unverified", "unknown"]).optional(),
  source: z.string().max(120).optional(),
});

const PrimitiveSchema = z.object({
  id: z.string().min(1).max(60),
  label: z.string().min(1).max(100),
  kind: z.enum(["box", "plane", "cylinder", "sphere", "cone", "landmark", "mesh-ref"]),
  role: z.enum(["ground", "architecture", "landmark", "obstacle", "backdrop"]),
  centerM: Vec3Schema,
  sizeM: z.tuple([z.number().gt(0).max(500), z.number().gt(0).max(500), z.number().gt(0).max(500)]).optional(),
  rotationYDeg: z.number().min(-360).max(360).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  pointsM: z.array(Vec3Schema).max(200).optional(),
  mediaId: z.string().optional(),
  description: z.string().max(300).optional(),
  provenance: z.enum(["reconstructed", "estimated", "manual", "unobserved"]),
  confidence: z.enum(["verified", "estimated", "unverified", "unknown"]),
  source: z.string().max(120).optional(),
  observedFrom: z.array(z.string().max(80)).max(30).optional(),
});

const CameraSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(80),
  positionM: Vec3Schema,
  targetM: Vec3Schema,
  focalLengthMm: z.number().min(4).max(1000).optional(),
  sensorWidthMm: z.number().min(4).max(100).optional(),
  rollDeg: z.number().min(-180).max(180).optional(),
});

const LightingSchema = z.object({
  name: z.string().min(1).max(80),
  sunAzimuthDeg: z.number().min(0).lt(360).optional(),
  sunElevationDeg: z.number().min(-90).max(90).optional(),
  keyColorK: z.number().min(1000).max(20000).optional(),
  ambient: z.number().min(0).max(4).optional(),
  provenance: z.enum(["reconstructed", "estimated", "manual", "unobserved"]),
  confidence: z.enum(["verified", "estimated", "unverified", "unknown"]),
});

const ArtifactSchema = z.object({
  kind: z.enum(["blend", "viewer-html", "cameras-json", "glb", "obj", "texture", "other"]),
  filename: z.string().min(1).max(160),
  mime: z.string().min(1).max(120),
  dataBase64: z.string().min(1),
});

export const Aha3dBridgeResponseSchema = z.object({
  schema: z.literal(AHA3D_META.responseSchema),
  providerId: z.string().optional(),
  model: z.string().optional(),
  coordinateSystem: z.literal("riui-v1").optional(),
  scene: z.object({
    anchors: z.array(AnchorSchema).max(60).default([]),
    geometry: z.array(PrimitiveSchema).max(200).default([]),
    cameras: z.array(CameraSchema).max(30).default([]),
    lightingStates: z.array(LightingSchema).max(20).optional(),
    unobserved: z.array(z.object({
      id: z.string().min(1).max(60),
      label: z.string().min(1).max(100),
      reason: z.string().max(400),
    })).max(20).optional(),
    notes: z.string().max(1000).optional(),
  }),
  artifacts: z.array(ArtifactSchema).max(24).default([]),
  provenance: z.enum(["reconstructed", "estimated"]),
  confidence: z.enum(["verified", "estimated"]),
  limitations: z.array(z.string().max(400)).max(12).default([]),
  license: z.string().max(120).optional(),
});

export type Aha3dBridgeResponse = z.infer<typeof Aha3dBridgeResponseSchema>;

function decodeBase64(value: string, label: string): Uint8Array {
  const clean = value.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) throw new Error(`AHA-3D bridge returned invalid base64 for ${label}.`);
  return new Uint8Array(Buffer.from(clean, "base64"));
}

/** Map the bridge response (already in RIUI coordinates) to the provider contract. */
export function mapAha3dResponse(payload: unknown, request: SpatialRoomRequest): SpatialRoomReconstructionResult {
  const parsed = Aha3dBridgeResponseSchema.parse(payload);
  const artifacts: SpatialRoomArtifact[] = parsed.artifacts.map((artifact) => {
    const bytes = decodeBase64(artifact.dataBase64, artifact.filename);
    if (bytes.length > 400 * 1024 * 1024) throw new Error(`AHA-3D artifact ${artifact.filename} exceeds 400 MB.`);
    return { kind: artifact.kind, filename: artifact.filename, mime: artifact.mime, bytes };
  });
  const anchors: SpatialAnchor[] = parsed.scene.anchors;
  const geometry: SpatialPrimitive[] = parsed.scene.geometry;
  const cameras: VirtualCamera[] = parsed.scene.cameras;
  const lightingStates: SpatialLightingState[] | undefined = parsed.scene.lightingStates;
  return {
    providerId: AHA3D_PROVIDER_ID,
    model: parsed.model?.trim() || "aha-3d",
    anchors,
    geometry,
    cameras,
    ...(lightingStates?.length ? { lightingStates } : {}),
    ...(parsed.scene.unobserved?.length ? { unobserved: parsed.scene.unobserved } : {}),
    artifacts,
    provenance: parsed.provenance,
    confidence: parsed.confidence,
    limitations: parsed.limitations.length ? parsed.limitations : AHA3D_LIMITATIONS,
    license: parsed.license?.trim() || AHA3D_META.license,
    mode: request.mode ?? "minimum",
    ...(parsed.scene.notes ? { notes: parsed.scene.notes } : {}),
  };
}

export function buildAha3dRequest(request: SpatialRoomRequest) {
  return {
    schema: AHA3D_META.bridgeSchema,
    assetId: request.assetId,
    mode: request.mode ?? "minimum",
    ...(request.rounds !== undefined ? { rounds: request.rounds } : {}),
    ...(request.shellStage !== undefined ? { shellStage: request.shellStage } : {}),
    coordinateSystem: "riui-v1",
    sources: request.sources.map((source) => ({
      mediaId: source.mediaId,
      kind: source.kind,
      mime: source.mime,
      ...(source.filename ? { filename: source.filename } : {}),
      dataBase64: Buffer.from(source.bytes).toString("base64"),
    })),
  };
}

export const aha3dProvider: SpatialProvider & {
  reconstructRoom: NonNullable<SpatialProvider["reconstructRoom"]>;
} = {
  id: AHA3D_PROVIDER_ID,
  label: "AHA-3D (reconstrucción de habitación)",
  info: {
    license: AHA3D_META.license,
    licenseClass: AHA3D_META.licenseClass,
    provenance: "reconstructed",
    requirements: {
      python: true,
      accelerator: "gpu",
      note: "Linux/WSL2, Python 3.11+, Blender 5.x, NVIDIA CUDA, SAM3 y Codex CLI. Se ejecuta fuera de RIUI y se conecta por RIUI_AHA3D_URL.",
    },
  },
  available: () => aha3dEnabled() && !!aha3dUrl(),
  async probe() {
    if (!this.available()) return false;
    try {
      const res = await fetch(`${aha3dUrl()}/health`, {
        headers: aha3dToken() ? { authorization: `Bearer ${aha3dToken()}` } : undefined,
        signal: AbortSignal.timeout(1500),
      });
      return res.ok;
    } catch {
      return false;
    }
  },
  capabilities: {
    plates: false, depth: false, pointMap: true, normals: false, cameraEstimate: true,
    reconstruction: true, objectReconstruction: true, novelView: false, segmentation: true,
    geometryExport: true, pose: true, schematic: false,
  },
  async reconstructRoom(request: SpatialRoomRequest): Promise<SpatialRoomReconstructionResult> {
    const base = aha3dUrl();
    if (!aha3dEnabled() || !base) {
      throw new Error("AHA-3D no está configurado. Define RIUI_AHA3D_URL (y RIUI_AHA3D_TOKEN si tu puente lo pide).");
    }
    const res = await fetch(`${base}/v1/reconstruct`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(aha3dToken() ? { authorization: `Bearer ${aha3dToken()}` } : {}),
      },
      body: JSON.stringify(buildAha3dRequest(request)),
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      throw new Error(`AHA-3D respondió ${res.status}${detail ? `: ${detail}` : ""}`);
    }
    const payload = await res.json();
    return mapAha3dResponse(payload, request);
  },
};
