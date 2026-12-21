import { test } from "node:test";
import assert from "node:assert/strict";
import { aha3dMockProvider, AHA3D_MOCK_LIMITATIONS, AHA3D_MOCK_PROVIDER_ID } from "@/lib/providers/spatial-aha3d-mock";
import { AHA3D_META, AHA3D_PROVIDER_ID, aha3dProvider, buildAha3dRequest, mapAha3dResponse } from "@/lib/providers/spatial-aha3d";
import { allSpatialProviders, findSpatialProvider } from "@/lib/providers/spatial-registry";
import { applyRoomReconstruction } from "@/lib/domain/spatial-reconstruction";
import { normalizeSpatialScene } from "@/lib/domain/spatial-proxy";
import type { SpatialRoomRequest } from "@/lib/providers/spatial";

const request = (overrides: Partial<SpatialRoomRequest> = {}): SpatialRoomRequest => ({
  assetId: "ast_room",
  sources: [{ mediaId: "med_video", kind: "video", mime: "video/mp4", filename: "room.mp4", bytes: new Uint8Array([1, 2, 3, 4]) }],
  mode: "minimum",
  ...overrides,
});

test("AHA-3D contract mock returns an estimated room, cameras and placeholder artifacts", async () => {
  const result = await aha3dMockProvider.reconstructRoom(request());
  assert.equal(result.providerId, AHA3D_MOCK_PROVIDER_ID);
  assert.equal(result.provenance, "estimated");
  assert.equal(result.confidence, "estimated");
  assert.equal(result.mode, "minimum");
  assert.ok(result.geometry.some((primitive) => primitive.id === "floor"));
  assert.ok(result.geometry.every((primitive) => primitive.provenance === "estimated" && primitive.confidence === "estimated"));
  assert.ok(result.anchors.some((anchor) => anchor.id === "centre"));
  assert.equal(result.cameras.length, 2);
  const kinds = result.artifacts.map((artifact) => artifact.kind);
  for (const kind of ["blend", "viewer-html", "cameras-json"]) assert.ok(kinds.includes(kind as never), kind);
  assert.ok(result.artifacts.every((artifact) => artifact.bytes.length > 0));
  assert.deepEqual(result.limitations, AHA3D_MOCK_LIMITATIONS);
  assert.match(result.notes ?? "", /1 fuente/);
});

test("spatial registry exposes AHA-3D as optional and the mock as always available", async () => {
  const previous = process.env.RIUI_AHA3D_URL;
  delete process.env.RIUI_AHA3D_URL;
  try {
    assert.equal(aha3dProvider.available(), false);
    assert.equal(findSpatialProvider(AHA3D_PROVIDER_ID)?.capabilities.reconstruction, true);
    const ids = allSpatialProviders().map((provider) => provider.id);
    for (const id of ["proxy-plan", "depth-anything-v2-small", AHA3D_PROVIDER_ID, AHA3D_MOCK_PROVIDER_ID]) assert.ok(ids.includes(id), id);
    const summaries = await import("@/lib/providers/spatial-registry").then((mod) => mod.listSpatialProviderSummaries());
    const real = summaries.find((entry) => entry.id === AHA3D_PROVIDER_ID)!;
    const mock = summaries.find((entry) => entry.id === AHA3D_MOCK_PROVIDER_ID)!;
    assert.equal(real.available, false);
    assert.equal(real.info.license, "Apache-2.0");
    assert.equal(real.info.licenseClass, "commercial");
    assert.equal(mock.available, true);
    assert.equal(mock.info.provenance, "estimated");
  } finally {
    if (previous === undefined) delete process.env.RIUI_AHA3D_URL;
    else process.env.RIUI_AHA3D_URL = previous;
  }
});

test("AHA-3D bridge response maps to RIUI coordinates contract and rejects invalid payloads", () => {
  const payload = {
    schema: AHA3D_META.responseSchema,
    model: "aha-3d-1.1",
    coordinateSystem: "riui-v1",
    scene: {
      anchors: [{ id: "door", label: "the door", positionM: [-1, 0, -2.5], provenance: "reconstructed", confidence: "estimated" }],
      geometry: [{
        id: "wall-front", label: "front wall", kind: "box", role: "architecture", centerM: [0, 1.35, 2.8],
        sizeM: [4.4, 2.7, 0.1], provenance: "reconstructed", confidence: "estimated",
      }],
      cameras: [{ id: "cam-01", name: "master", positionM: [0, 1.6, 2.4], targetM: [0, 1.2, -1], focalLengthMm: 24 }],
      lightingStates: [{ name: "dawn", provenance: "estimated", confidence: "estimated" }],
      notes: "room rebuilt from 12 s video",
    },
    artifacts: [{ kind: "blend", filename: "room.blend", mime: "application/octet-stream", dataBase64: Buffer.from("BLENDER").toString("base64") }],
    provenance: "reconstructed",
    confidence: "estimated",
    limitations: ["hidden corners are guessed"],
  };
  const result = mapAha3dResponse(payload, request({ mode: "full" }));
  assert.equal(result.providerId, AHA3D_PROVIDER_ID);
  assert.equal(result.model, "aha-3d-1.1");
  assert.equal(result.provenance, "reconstructed");
  assert.equal(result.mode, "full");
  assert.equal(result.license, AHA3D_META.license);
  assert.equal(result.geometry[0].provenance, "reconstructed");
  assert.equal(result.cameras[0].focalLengthMm, 24);
  assert.equal(Buffer.from(result.artifacts[0].bytes).toString(), "BLENDER");
  assert.equal(result.lightingStates?.[0].name, "dawn");

  assert.throws(() => mapAha3dResponse({ ...payload, schema: "wrong" }, request()));
  assert.throws(() => mapAha3dResponse({
    ...payload,
    artifacts: [{ kind: "blend", filename: "room.blend", mime: "application/octet-stream", dataBase64: "not base64!!" }],
  }, request()));
});

test("the AHA-3D bridge request carries sources as base64 and defaults to minimum mode", () => {
  const built = buildAha3dRequest(request({ mode: undefined }));
  assert.equal(built.schema, AHA3D_META.bridgeSchema);
  assert.equal(built.mode, "minimum");
  assert.equal(built.sources[0].filename, "room.mp4");
  assert.equal(built.sources[0].dataBase64, Buffer.from([1, 2, 3, 4]).toString("base64"));
});

test("applying a reconstructed room keeps manual anchors, replaces geometry and separates mock from real provenance", async () => {
  const mock = await aha3dMockProvider.reconstructRoom(request());
  const existing = normalizeSpatialScene({
    assetId: "ast_room",
    anchors: [
      { id: "manual-mark", label: "the mark on the floor", positionM: [0, 0, 1], provenance: "manual", confidence: "unverified" },
      { id: "door", label: "old estimated door", positionM: [0, 0, 0], provenance: "estimated", confidence: "estimated" },
    ],
    geometry: [{ id: "proxy-ground", label: "proxy ground", kind: "box", role: "ground", centerM: [0, 0, 0], sizeM: [4, 0.1, 4], provenance: "estimated", confidence: "estimated" }],
    cameras: [{ id: "cam-old", name: "old camera", positionM: [0, 1.6, 4], targetM: [0, 1.2, 0] }],
  });
  const reconstruction = {
    providerId: mock.providerId, model: mock.model, mode: mock.mode, license: mock.license,
    sourceMediaIds: ["med_video"], generatedAt: "2026-12-21T10:00:00.000Z", limitations: mock.limitations,
  };
  const scene = applyRoomReconstruction({
    assetId: "ast_room", existing, result: mock, providerMode: "local", reconstruction,
    updatedAt: "2026-12-21T10:00:00.000Z", fallbackLighting: [],
  });
  assert.equal(scene.assetId, "ast_room");
  assert.equal(scene.provider?.id, AHA3D_MOCK_PROVIDER_ID);
  assert.equal(scene.provider?.mode, "local");
  assert.deepEqual(scene.reconstruction, reconstruction);
  assert.ok(scene.anchors.some((anchor) => anchor.id === "manual-mark" && anchor.provenance === "manual"), "manual anchor survives");
  assert.equal(scene.anchors.find((anchor) => anchor.id === "door")?.label, "the door", "provider anchor replaces old one");
  assert.ok(scene.geometry?.some((primitive) => primitive.id === "floor"));
  assert.ok(!scene.geometry?.some((primitive) => primitive.id === "proxy-ground"), "provider geometry replaces the proxy");
  assert.ok(scene.geometry?.every((primitive) => primitive.provenance === "estimated"));
  assert.equal(scene.cameras?.length, 3, "existing camera plus two imported cameras");
  assert.ok(scene.cameras?.some((camera) => camera.id === "cam-01"));
  assert.ok(scene.cameras?.some((camera) => camera.id === "cam-old"));
});
