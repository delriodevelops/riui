import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { boxOverlapForTest, buildSpatialFixture, projectWithScene } from "./spatial-fixtures.ts";
import { normalizeSpatialScene, proxyForAsset, sceneHash, suggestProxyScene } from "@/lib/domain/spatial-proxy";
import { resolveEffectiveSpatial, resolveShotSpatial, spatialPromptLine } from "@/lib/domain/spatial-scene";
import { boxesOverlap, facingFromYaw, rayBoxIntersection, verticalFovDeg, yawFromFacing } from "@/lib/domain/spatial-math";
import { depthAnythingV2Provider, depthModelInstalled, estimateDepthLocal } from "@/lib/providers/spatial-depth";
import { proxySpatialProvider, spatialCacheKey } from "@/lib/providers/spatial";
import { allSpatialProviders } from "@/lib/providers/spatial-registry";
import { compileShotImage, compileShotSetImage, compileShotVideo, buildContext } from "@/lib/prompting";
import { fitImageRefs } from "@/lib/prompting/context";
import { guidanceFingerprint, guidanceStatus, imageModelAcceptsSpatialGuide, SPATIAL_GUIDE_BLOCK } from "@/lib/domain/spatial-guidance";
import { ASSETS, anden, elena, maleta, project, shot, tomas } from "./fixtures";
import type { Asset, SpatialScene } from "@/lib/domain/types";

const assetMap = Object.fromEntries(ASSETS.map((a) => [a.id, a]));

test("legacy spatial scenes migrate to schema 2 without promoting anchors to verified truth", () => {
  const legacy: SpatialScene = { assetId: anden.id, anchors: [{ id: "clock", label: "the clock", positionM: [0, 3, 0] }] };
  const normalized = normalizeSpatialScene(legacy);
  assert.equal(normalized.schemaVersion, 2);
  assert.equal(normalized.coordinateSystem?.units, "m");
  assert.equal(normalized.coordinateSystem?.towardMasterCamera, "+Z");
  assert.equal(normalized.anchors[0].provenance, "estimated");
  assert.equal(normalized.anchors[0].confidence, "unverified");
  assert.deepEqual(normalized.geometry, []);
});

test("generic proxy geometry works for arbitrary locations and is always labelled estimated", () => {
  const p = project();
  p.bible.geography = "";
  const room: Asset = {
    ...anden, id: "a_room", name: "Habitación", slug: "room",
    description: "A small bedroom 4 m wide and 5 m long with a bed, a table and one door on the wall.",
  };
  const scene = suggestProxyScene(p, room);
  const ids = scene.geometry!.map((entry) => entry.id);
  for (const id of ["ground", "wall-back", "wall-front", "wall-left", "wall-right", "ceiling", "bed", "table", "door"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.some((id) => id === "track" || id === "canopy" || id === "column-1"), "no station-specific geometry in a bedroom");
  assert.ok(scene.anchors.every((anchor) => anchor.provenance === "estimated" && anchor.confidence === "estimated"));
  assert.ok(scene.geometry!.every((entry) => entry.provenance === "estimated"));
  assert.ok(scene.unobserved?.length, "unobserved zones are declared");
  assert.notEqual(sceneHash(scene), sceneHash({ ...scene, geometry: scene.geometry!.slice(0, 3) }));
});

test("proxy dimensions follow explicit scale text and generic object presets", () => {
  const maletaProxy = proxyForAsset(maleta);
  assert.equal(maletaProxy.dimensionsM[0], 0.6, "60 cm wide from the asset scale text");
  const train: Asset = {
    ...maleta, id: "a_tren", kind: "prop", name: "Tren", slug: "tren", handle: "the steam train",
    description: "A full-size steam train with five carriages.", scale: "",
  };
  const trainProxy = proxyForAsset(train);
  assert.ok(trainProxy.dimensionsM[0] > 2 && trainProxy.dimensionsM[2] > 30, "preset is not toy-sized");
  const unknown: Asset = { ...maleta, id: "a_x", name: "Cosa", slug: "cosa", description: "An unspecified object.", scale: "" };
  const unknownProxy = proxyForAsset(unknown);
  assert.equal(unknownProxy.provenance, "estimated");
});

test("spatial math keeps canonical conventions: azimuth, yaw, FOV, ray box", () => {
  assert.equal(verticalFovDeg(50, 36, "16:9"), 22.9);
  const yaw = yawFromFacing(facingFromYaw(90));
  assert.ok(Math.abs((yaw ?? 0) - 90) < 1e-6);
  assert.deepEqual(facingFromYaw(0).map((v) => Math.round(v * 1000) / 1000), [0, 0, -1]);
  const box = { centerM: [0, 1, 0] as [number, number, number], sizeM: [2, 2, 2] as [number, number, number] };
  assert.ok(rayBoxIntersection([0, 1, 5], [0, 0, -1], box) !== null);
  assert.equal(rayBoxIntersection([0, 1, 5], [0, 0, 1], box), null);
  assert.ok(boxesOverlap(box, { centerM: [1.5, 1, 0], sizeM: [2, 2, 2] }));
  assert.ok(!boxesOverlap(box, { centerM: [2.5, 1, 0], sizeM: [2, 2, 2] }));
  assert.equal(boxOverlapForTest(), true);
});

test("deterministic validators flag collisions, obstacles, occlusion, camera placement, scale and sides", () => {
  const fixture = buildSpatialFixture();
  const rules = (s: ReturnType<typeof fixture.shotWith>) => resolveShotSpatial(fixture.project, s, assetMap)!.issues.map((i) => i.rule);
  // Two characters 0.45 m apart overlap as bodies though not as points; one is inside a pillar.
  const collision = fixture.shotWith({
    blocking: {
      before: [
        { assetId: elena.id, positionM: [2, 0, 1] },
        { assetId: tomas.id, positionM: [2.45, 0, 1] },
      ],
      camera: { positionM: [2, 1.5, 1], targetM: [0, 1.5, 0] },
    },
  });
  const r1 = rules(collision);
  for (const rule of ["spatial-collision", "spatial-obstacle-overlap", "spatial-camera-inside-geometry"]) assert.ok(r1.includes(rule), rule);
});

test("occlusion, scale mismatch, eyelines, side claims and anchor distance are reported with reliability", () => {
  const fixture = buildSpatialFixture({ extraSubjects: [{ assetId: maleta.id, shape: "box", dimensionsM: [1.8, 1.2, 0.6], provenance: "manual", confidence: "estimated" }] });
  const s = fixture.shotWith({
    assetIds: [elena.id, tomas.id, maleta.id, anden.id],
    propStates: { [elena.id]: "frame-right", [maleta.id]: "at the station clock" },
    blocking: {
      before: [
        { assetId: elena.id, positionM: [-1.5, 0, 0], anchorId: "clock", yawDeg: 180, lookAt: tomas.id },
        { assetId: tomas.id, positionM: [-1.5, 0, -2], yawDeg: 0 },
        { assetId: maleta.id, positionM: [-1, 0, 3] },
      ],
      camera: { positionM: [0, 1.5, 5], targetM: [0, 1.5, 0] },
    },
  });
  const issues = resolveShotSpatial(fixture.project, s, assetMap)!.issues;
  const rules = issues.map((i) => i.rule);
  for (const rule of ["spatial-scale-mismatch", "spatial-eyeline-mismatch", "spatial-anchor-state-mismatch"]) assert.ok(rules.includes(rule), rule);
  const wallIssue = issues.find((i) => i.rule === "spatial-occluded");
  assert.ok(wallIssue, "wall occludes the actor");
  assert.equal(wallIssue.reliability, "estimated");
  // Side claim: Elena is at x=-1.5, left of the frame, but declares frame-right.
  assert.ok(rules.includes("spatial-side-mismatch"));
  // Unknown eye line: no facing direction declared.
  const unknown = fixture.shotWith({ blocking: { before: [{ assetId: elena.id, positionM: [0, 0, 0], lookAt: tomas.id }, { assetId: tomas.id, positionM: [1, 0, -2] }], camera: { positionM: [0, 1.5, 5], targetM: [0, 1.5, 0] } } });
  const unknownIssues = resolveShotSpatial(fixture.project, unknown, assetMap)!.issues;
  assert.ok(unknownIssues.some((i) => i.rule === "spatial-eyeline-unknown" && i.reliability === "unknown"));
});

test("previous blocking end is inherited when a shot has no explicit start, and teleports are flagged", () => {
  const fixture = buildSpatialFixture();
  const first = fixture.shotWith({ id: "s1", blocking: { before: [{ assetId: elena.id, positionM: [0, 0, 0] }], after: [{ assetId: elena.id, positionM: [2, 0, 0] }], camera: { positionM: [0, 1.5, 5], targetM: [0, 1.5, 0] } } });
  const inheritedShot = fixture.shotWith({ id: "s2", blocking: { camera: { positionM: [0, 1.5, 5], targetM: [0, 1.5, 0] } } });
  const teleport = fixture.shotWith({ id: "s3", blocking: { before: [{ assetId: elena.id, positionM: [8, 0, -4] }], camera: { positionM: [0, 1.5, 5], targetM: [0, 1.5, 0] } } });
  const p = projectWithScene(fixture.scene, [first, inheritedShot, teleport]);
  const resolvedInherited = resolveShotSpatial(p, inheritedShot, assetMap)!;
  const inherited = resolvedInherited.before.find((entry) => entry.assetId === elena.id);
  assert.ok(inherited?.inherited, "start inherited from previous end");
  assert.deepEqual(inherited?.positionM, [2, 0, 0]);
  assert.ok(!resolvedInherited.issues.some((i) => i.rule === "blocking-teleport"));
  const resolvedTeleport = resolveShotSpatial(p, teleport, assetMap)!;
  assert.ok(resolvedTeleport.issues.some((i) => i.rule === "blocking-teleport"));
});

test("inferred axis continuity warns when the camera crosses the line between two characters", () => {
  const fixture = buildSpatialFixture();
  const cast = (z: number) => [{ assetId: elena.id, positionM: [0, 0, z] as [number, number, number] }, { assetId: tomas.id, positionM: [4, 0, z] as [number, number, number] }];
  const first = fixture.shotWith({ id: "s1", blocking: { before: cast(0), after: cast(0), camera: { positionM: [2, 1.5, -5], targetM: [2, 1.2, 0] } } });
  const second = fixture.shotWith({ id: "s2", blocking: { before: cast(0), camera: { positionM: [2, 1.5, 5], targetM: [2, 1.2, 0] } } });
  const p = projectWithScene(fixture.scene, [first, second]);
  const issues = resolveShotSpatial(p, second, assetMap)!.issues;
  assert.ok(issues.some((i) => i.rule === "spatial-axis-continuity"));
  const explained = { ...second, axisReason: "Deliberate 180-degree turn to follow her reaction." };
  const p2 = projectWithScene(fixture.scene, [first, explained]);
  assert.ok(!resolveShotSpatial(p2, explained, assetMap)!.issues.some((i) => i.rule === "spatial-axis-continuity"));
});

test("derived proxy validation warns without changing prompts; saved spatial scene still drives the prompt", () => {
  const p = project([shot()]);
  const derived = resolveEffectiveSpatial(p, p.shots[0], assetMap)!;
  assert.equal(derived.scene.provider?.mode, "proxy");
  assert.ok(derived.issues.some((i) => i.rule === "spatial-derived-scene"));
  const compiled = compileShotImage(buildContext(p, ASSETS, p.shots[0]));
  assert.doesNotMatch(compiled.prompt, /PLACE PLAN|BLOCKING AND LAYERS/);
  const withScene = projectWithScene(buildSpatialFixture().scene, p.shots);
  assert.match(compileShotImage(buildContext(withScene, ASSETS, p.shots[0])).prompt, /PLACE PLAN|BLOCKING AND LAYERS/);
  assert.match(spatialPromptLine(resolveShotSpatial(withScene, p.shots[0], assetMap), assetMap), /PLACE PLAN|BLOCKING AND LAYERS/);
});

test("provider registry separates commercial optional depth from research-only models", async () => {
  const providers = allSpatialProviders();
  assert.deepEqual(providers.map((p) => p.id), ["proxy-plan", "depth-anything-v2-small", "aha-3d", "aha-3d-mock"]);
  const aha = providers.find((p) => p.id === "aha-3d")!;
  assert.equal(aha.info.license, "Apache-2.0");
  assert.equal(aha.info.licenseClass, "commercial");
  assert.equal(aha.capabilities.reconstruction, true);
  assert.equal(providers.find((p) => p.id === "aha-3d-mock")!.info.provenance, "estimated");
  assert.equal(depthAnythingV2Provider.info.license, "Apache-2.0");
  assert.equal(depthAnythingV2Provider.info.licenseClass, "commercial");
  assert.equal(depthAnythingV2Provider.info.requirements.python, false);
  assert.equal(depthAnythingV2Provider.capabilities.depth, true);
  assert.equal(depthAnythingV2Provider.capabilities.reconstruction, false);
  assert.equal(proxySpatialProvider.info.licenseClass, "commercial");
  assert.match(spatialCacheKey("p", "m", { a: 1 }), /^[0-9a-f]{16}$/);
  const geometry = await proxySpatialProvider.exportGeometry({ scene: buildSpatialFixture().scene });
  assert.match(geometry.data, /riui-spatial-geometry\/1/);
});

test("depth provider degrades gracefully when disabled or model is missing", async () => {
  const previousEnabled = process.env.RIUI_SPATIAL_DEPTH;
  const previousModel = process.env.RIUI_SPATIAL_DEPTH_MODEL;
  try {
    process.env.RIUI_SPATIAL_DEPTH = "off";
    assert.equal(depthAnythingV2Provider.available(), false);
    delete process.env.RIUI_SPATIAL_DEPTH;
    process.env.RIUI_SPATIAL_DEPTH_MODEL = path.join(process.cwd(), "does-not-exist.onnx");
    assert.equal(depthModelInstalled(), false);
    assert.equal(depthAnythingV2Provider.available(), false);
    await assert.rejects(() => estimateDepthLocal(new Uint8Array([1, 2, 3])));
  } finally {
    if (previousEnabled === undefined) delete process.env.RIUI_SPATIAL_DEPTH; else process.env.RIUI_SPATIAL_DEPTH = previousEnabled;
    if (previousModel === undefined) delete process.env.RIUI_SPATIAL_DEPTH_MODEL; else process.env.RIUI_SPATIAL_DEPTH_MODEL = previousModel;
  }
});

function withFreshGuide(partial: Partial<Parameters<typeof shot>[0]> = {}, assetIds = ASSETS) {
  const fixture = buildSpatialFixture();
  const s = fixture.shotWith({
    assetIds: [elena.id, anden.id, maleta.id],
    blocking: { before: [{ assetId: elena.id, positionM: [0, 0, 0] }], camera: { positionM: [0, 1.6, 6], targetM: [0, 1.4, 0], focalLengthMm: 35 } },
    ...partial,
  });
  const p = projectWithScene(fixture.scene, [s]);
  const map = Object.fromEntries(assetIds.map((a) => [a.id, a]));
  const fp = guidanceFingerprint(p, s, map)!;
  p.resources.push({
    id: "res_guide", slug: "guia-espacial", name: "Guía espacial · encuadre", mediaId: "m_guide", type: "image",
    note: "Schematic guide", createdAt: "2026-12-18T00:00:00.000Z",
    spatialGuidance: {
      shotId: s.id, locationId: anden.id, kind: "rgb", sceneHash: fp.sceneHash, cameraHash: fp.cameraHash,
      blockingHash: fp.blockingHash, lightState: fp.lightState, aspect: fp.aspect, width: 1280, height: 720,
      provenance: "estimated", providerId: "three-js-guide",
    },
  });
  return { p, s, map: { ...assetMap, ...map } };
}

test("fresh spatial guidance complements canonical references and is gated by model capability", () => {
  const { p, s, map } = withFreshGuide();
  const nb3 = compileShotImage(buildContext(p, ASSETS, s), "google/nano-banana-3");
  const guideRef = nb3.refs.find((ref) => ref.role === "spatial-guide");
  assert.ok(guideRef, "content-reference model receives the guide");
  assert.equal(guideRef.mediaId, "m_guide");
  assert.match(guideRef.scope, /Never copy its greybox surfaces/);
  assert.ok(nb3.refs.some((ref) => ref.role === "sheet" && ref.assetId === elena.id), "canonical character sheet preserved");
  assert.ok(nb3.refs.some((ref) => ref.role === "plate" && ref.assetId === anden.id), "canonical location plate preserved");
  assert.ok(nb3.refs.some((ref) => ref.role === "object" && ref.assetId === maleta.id), "canonical prop preserved");
  assert.ok(nb3.refs.findIndex((ref) => ref.role === "spatial-guide") > nb3.refs.findIndex((ref) => ref.role === "plate"));
  assert.match(nb3.prompt, /SPATIAL GUIDE — CRITICAL/);
  assert.match(nb3.prompt, /Never reproduce its greybox materials/);
  // Style-only endpoint must never receive the guide as content.
  const seedream = compileShotImage(buildContext(p, ASSETS, s), "bytedance/seedream-5-5");
  assert.ok(!seedream.refs.some((ref) => ref.role === "spatial-guide"));
  assert.ok(!seedream.prompt.includes(SPATIAL_GUIDE_BLOCK));
  assert.equal(imageModelAcceptsSpatialGuide(undefined), false);
  // Set compiler: plate stays first canonical reference; the guide is optional and second.
  const set = compileShotSetImage(buildContext(p, ASSETS, s), "google/nano-banana-3");
  assert.equal(set.refs[0].role, "plate");
  assert.equal(set.refs[1].role, "spatial-guide");
  assert.match(set.prompt, /SPATIAL GUIDE — CRITICAL/);
  // Tight reference budgets drop the optional guide before canonical references.
  const kept = fitImageRefs([
    { mediaId: "sheet", role: "sheet", assetId: elena.id, scope: "identity" },
    { mediaId: "m_guide", role: "spatial-guide", scope: "guide" },
  ], 1);
  assert.deepEqual(kept.map((ref) => ref.mediaId), ["sheet"]);
});

test("guidance is fresh only for the exact camera/blocking/scene and is dropped when stale", () => {
  const { p, s, map } = withFreshGuide();
  assert.equal(guidanceStatus(p, s, map).reason, undefined);
  assert.ok(guidanceStatus(p, s, map).fresh);
  const moved = { ...s, blocking: { ...s.blocking, camera: { ...s.blocking!.camera, positionM: [2, 1.6, 6] as [number, number, number] } } };
  const p2 = projectWithScene(p.spatialScenes![0], [moved]);
  p2.resources = p.resources;
  const status = guidanceStatus(p2, moved, map);
  assert.equal(status.reason, "stale");
  assert.equal(status.fresh, undefined);
  const compiled = compileShotImage(buildContext(p2, ASSETS, moved), "google/nano-banana-3");
  assert.ok(!compiled.refs.some((ref) => ref.role === "spatial-guide"));
  assert.ok(compiled.issues.some((issue) => issue.rule === "spatial-guide-stale"));
  // Explicit off switch wins even when fresh.
  const off = { ...s, spatialGuidance: { mode: "off" as const } };
  const p3 = projectWithScene(p.spatialScenes![0], [off]);
  p3.resources = p.resources;
  assert.equal(guidanceStatus(p3, off, map).reason, "off");
  assert.ok(!compileShotImage(buildContext(p3, ASSETS, off), "google/nano-banana-3").refs.some((ref) => ref.role === "spatial-guide"));
});

test("video guidance attaches only for reference-driven clips and never over a start frame", () => {
  const { p, s } = withFreshGuide();
  const noStart = { ...s, fromKeyframe: false };
  const pNoStart = projectWithScene(p.spatialScenes![0], [noStart]);
  pNoStart.resources = p.resources;
  const seedance = compileShotVideo(buildContext(pNoStart, ASSETS, noStart), "bytedance/seedance-2-5");
  assert.ok(seedance.refs.some((ref) => ref.role === "spatial-guide"));
  assert.match(seedance.prompt, /SPATIAL GUIDE — CRITICAL/);
  const withStart = compileShotVideo(buildContext(p, ASSETS, s), "bytedance/seedance-2-5");
  assert.ok(withStart.startFrame, "starts from keyframe");
  assert.ok(!withStart.refs.some((ref) => ref.role === "spatial-guide"), "no guide when the start frame already fixes the opening");
  assert.ok(!withStart.prompt.includes(SPATIAL_GUIDE_BLOCK));
  const kling = compileShotVideo(buildContext(pNoStart, ASSETS, noStart), "kling/kling-4-5-preview");
  assert.ok(!kling.refs.some((ref) => ref.role === "spatial-guide"), "model without image refs never gets a guide");
});

const modelFile = path.join(process.cwd(), "data", "models", "depth-anything-v2-small.onnx");
const samplePlate = path.join(process.cwd(), "seed", "el-anden", "refs", "anden_master-01.webp");
test("optional local depth provider returns estimated relative depth (skipped when weights are not downloaded)", { skip: !existsSync(modelFile) || !existsSync(samplePlate) }, async () => {
  const result = await estimateDepthLocal(new Uint8Array(readFileSync(samplePlate)));
  assert.equal(result.provenance, "estimated");
  assert.equal(result.depthKind, "relative-inverse");
  assert.equal(result.format, "png");
  assert.ok(result.width > 100 && result.height > 100);
  assert.ok(result.data.length > 1000);
  assert.ok(result.stats.max > result.stats.min);
  assert.ok(result.limitations.length >= 3);
});
