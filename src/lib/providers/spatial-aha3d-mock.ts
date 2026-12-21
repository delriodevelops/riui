import type {
  SpatialAnchor,
  SpatialLightingState,
  SpatialPrimitive,
  VirtualCamera,
} from "@/lib/domain/types";
import type { SpatialProvider, SpatialRoomRequest, SpatialRoomReconstructionResult } from "./spatial";

/**
 * Contract mock for the AHA-3D room reconstruction provider. It never runs
 * Blender or any model: it returns a deterministic small room, two calibrated
 * cameras and placeholder artifacts so the whole flow (API, persistence, 3D
 * viewer, resource labels, resource artifacts) can be exercised today. Every
 * output is explicitly "estimated" and the provider is labelled as a mock.
 */

export const AHA3D_MOCK_PROVIDER_ID = "aha-3d-mock";
export const AHA3D_PROVIDER_ID = "aha-3d";

export const AHA3D_MOCK_LIMITATIONS = [
  "Simulación determinista del contrato AHA-3D: no reconstruye la habitación real ni ejecuta Blender, Pi3X, SAM3 ni Codex.",
  "Geometría, cámaras y anclas son estimadas y sin verificar; nunca deben presentarse como reconstrucción real.",
  "Los artefactos (.blend, visor HTML, cameras.json) son marcadores de contrato, no archivos utilizables en producción.",
];

function roomScene() {
  const width = 4.4;
  const length = 5.6;
  const height = 2.75;
  const halfW = width / 2;
  const halfL = length / 2;
  const t = 0.16;
  const geometry: SpatialPrimitive[] = [
    { id: "floor", label: "reconstructed floor", kind: "box", role: "ground", centerM: [0, -0.05, 0], sizeM: [width + 0.2, 0.1, length + 0.2], provenance: "estimated", confidence: "estimated", source: AHA3D_MOCK_PROVIDER_ID },
    { id: "wall-back", label: "back wall", kind: "box", role: "architecture", centerM: [0, height / 2, -halfL - t / 2], sizeM: [width + 0.2, height, t], provenance: "estimated", confidence: "estimated", source: AHA3D_MOCK_PROVIDER_ID },
    { id: "wall-front", label: "front wall", kind: "box", role: "architecture", centerM: [0, height / 2, halfL + t / 2], sizeM: [width + 0.2, height, t], provenance: "estimated", confidence: "estimated", source: AHA3D_MOCK_PROVIDER_ID },
    { id: "wall-left", label: "left wall", kind: "box", role: "architecture", centerM: [-halfW - t / 2, height / 2, 0], sizeM: [t, height, length], provenance: "estimated", confidence: "estimated", source: AHA3D_MOCK_PROVIDER_ID },
    { id: "wall-right", label: "right wall", kind: "box", role: "architecture", centerM: [halfW + t / 2, height / 2, 0], sizeM: [t, height, length], provenance: "estimated", confidence: "estimated", source: AHA3D_MOCK_PROVIDER_ID },
    { id: "ceiling", label: "ceiling", kind: "box", role: "architecture", centerM: [0, height + 0.05, 0], sizeM: [width + 0.2, 0.1, length + 0.2], provenance: "estimated", confidence: "estimated", source: AHA3D_MOCK_PROVIDER_ID },
    { id: "table", label: "table", kind: "box", role: "obstacle", centerM: [0.9, 0.38, -0.4], sizeM: [1.4, 0.76, 0.8], provenance: "estimated", confidence: "estimated", source: AHA3D_MOCK_PROVIDER_ID },
    { id: "door", label: "door", kind: "box", role: "architecture", centerM: [-1.1, 1.02, -halfL + 0.02], sizeM: [0.95, 2.05, 0.08], provenance: "estimated", confidence: "estimated", source: AHA3D_MOCK_PROVIDER_ID },
    { id: "window", label: "window", kind: "box", role: "architecture", centerM: [halfW - 0.02, 1.45, 0.2], sizeM: [0.08, 1.25, 1.4], provenance: "estimated", confidence: "estimated", source: AHA3D_MOCK_PROVIDER_ID },
  ];
  const anchors: SpatialAnchor[] = [
    { id: "centre", label: "the centre of the room", positionM: [0, 0, 0], provenance: "estimated", confidence: "estimated", source: AHA3D_MOCK_PROVIDER_ID },
    { id: "door", label: "the door", positionM: [-1.1, 0, -halfL + 0.5], provenance: "estimated", confidence: "estimated", source: AHA3D_MOCK_PROVIDER_ID },
    { id: "window", label: "the window", positionM: [halfW - 0.6, 0, 0.2], provenance: "estimated", confidence: "estimated", source: AHA3D_MOCK_PROVIDER_ID },
    { id: "table", label: "the table", positionM: [0.9, 0, -0.4], provenance: "estimated", confidence: "estimated", source: AHA3D_MOCK_PROVIDER_ID },
  ];
  const cameras: VirtualCamera[] = [
    { id: "cam-01", name: "AHA-3D · master doorway", positionM: [0, 1.55, halfL - 0.5], targetM: [0, 1.15, -0.8], focalLengthMm: 26, sensorWidthMm: 36 },
    { id: "cam-02", name: "AHA-3D · reverse corner", positionM: [-halfW + 0.45, 1.5, -halfL + 0.6], targetM: [0.7, 1.05, 0.6], focalLengthMm: 24, sensorWidthMm: 36 },
  ];
  return { width, length, height, geometry, anchors, cameras };
}

function mockArtifacts(assetId: string, cameras: VirtualCamera[]) {
  const blend = `BLENDER-v503\n# RIUI AHA-3D contract mock for asset ${assetId}\n# This is a placeholder, not a usable .blend file.\n`;
  const camerasJson = JSON.stringify({
    schema: "riui-aha3d-cameras/1",
    coordinateSystem: "metres, +X right, +Y up, +Z toward the master camera",
    mock: true,
    cameras: cameras.map((camera) => ({
      id: camera.id, name: camera.name, positionM: camera.positionM, targetM: camera.targetM,
      focalLengthMm: camera.focalLengthMm, sensorWidthMm: camera.sensorWidthMm,
    })),
  }, null, 2);
  const viewer = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>AHA-3D mock viewer</title></head><body><main><h1>AHA-3D contract mock</h1><p>Asset ${assetId}. This placeholder stands in for the AHA-3D standalone WebGL2 viewer; it is not a reconstruction.</p></main></body></html>`;
  return [
    { kind: "blend" as const, filename: `${assetId}-room.blend`, mime: "application/octet-stream", bytes: new TextEncoder().encode(blend) },
    { kind: "viewer-html" as const, filename: `${assetId}-viewer.html`, mime: "text/html", bytes: new TextEncoder().encode(viewer) },
    { kind: "cameras-json" as const, filename: `${assetId}-cameras.json`, mime: "application/json", bytes: new TextEncoder().encode(camerasJson) },
  ];
}

export const aha3dMockProvider: SpatialProvider & {
  reconstructRoom: NonNullable<SpatialProvider["reconstructRoom"]>;
} = {
  id: AHA3D_MOCK_PROVIDER_ID,
  label: "AHA-3D · simulación de contrato",
  info: {
    license: "Mock determinista (sin modelo real)",
    licenseClass: "commercial",
    provenance: "estimated",
    requirements: {
      python: false,
      accelerator: "none",
      note: "Sustituye a AHA-3D para probar el contrato sin Linux, CUDA, Blender ni Codex. Todo el resultado es estimado.",
    },
  },
  available: () => true,
  capabilities: {
    plates: true, depth: false, pointMap: false, normals: false, cameraEstimate: true,
    reconstruction: true, objectReconstruction: false, novelView: false, segmentation: false,
    geometryExport: true, pose: true, schematic: true,
  },
  async reconstructRoom(request: SpatialRoomRequest): Promise<SpatialRoomReconstructionResult> {
    const room = roomScene();
    const lightingStates: SpatialLightingState[] = [
      { name: "mock neutral daylight", sunAzimuthDeg: 135, sunElevationDeg: 28, keyColorK: 5600, ambient: 1.1, provenance: "estimated", confidence: "estimated" },
    ];
    return {
      providerId: AHA3D_MOCK_PROVIDER_ID,
      model: "aha-3d-contract-mock",
      anchors: room.anchors,
      geometry: room.geometry,
      cameras: room.cameras,
      lightingStates,
      unobserved: [{
        id: "unseen-corners",
        label: "Corners outside the mock video",
        reason: "La simulación no observa ninguna imagen real: todo el volumen es una habitación de contrato.",
      }],
      artifacts: mockArtifacts(request.assetId, room.cameras),
      provenance: "estimated",
      confidence: "estimated",
      limitations: AHA3D_MOCK_LIMITATIONS,
      license: "Mock determinista (sin modelo real)",
      mode: request.mode ?? "minimum",
      notes: `Simulación de contrato AHA-3D con ${request.sources.length} fuente${request.sources.length === 1 ? "" : "s"}. No se ejecutó ningún modelo.`,
    };
  },
};
