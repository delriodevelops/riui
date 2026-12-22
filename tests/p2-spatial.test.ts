import { test } from "node:test";
import assert from "node:assert/strict";
import { compositionStrategy, horizontalFovDeg, planSvg, projectPoint, resolveShotSpatial, spatialPromptLine } from "@/lib/domain/spatial-scene";
import { resolveLocationView } from "@/lib/domain/spatial";
import { proxySpatialProvider } from "@/lib/providers/spatial";
import { buildContext, compileShotImage, compileShotVideo } from "@/lib/prompting";
import { ASSETS, anden, elena, project, shot } from "./fixtures";
import type { SpatialScene, SpatialView } from "@/lib/domain/types";

const scene: SpatialScene = {
  assetId: anden.id,
  anchors: [
    { id: "clock", label: "the station clock", positionM: [0, 3, 0] },
    { id: "door", label: "the train door", positionM: [8, 0, 4] },
    { id: "edge", label: "the platform edge", positionM: [4, 0, 3] },
  ],
  cameras: [{ id: "wide", name: "Wide from the entrance", positionM: [4, 1.6, 12], targetM: [4, 1.4, 0], focalLengthMm: 35 }],
};

test("spatial plan projects blocking into depth layers and the compiled keyframe keeps them consistent", () => {
  const s = shot({
    blocking: {
      before: [
        { assetId: elena.id, positionM: [4, 0, 8] },
        { assetId: "a_maleta", anchorId: "edge" },
      ],
      after: [{ assetId: elena.id, anchorId: "door" }],
      camera: { positionM: [4, 1.6, 10], targetM: [4, 1.4, 0], focalLengthMm: 50 },
    },
  });
  const p = project([s]);
  p.spatialScenes = [scene];
  const resolved = resolveShotSpatial(p, s, Object.fromEntries(ASSETS.map((a) => [a.id, a])));
  assert.ok(resolved?.camera);
  assert.equal(resolved.projected.find((e) => e.assetId === elena.id)?.layer, "foreground");
  assert.equal(resolved.projected.find((e) => e.assetId === "a_maleta")?.layer, "midground");
  assert.equal(horizontalFovDeg(50, 36), 39.6);
  const line = spatialPromptLine(resolved, Object.fromEntries(ASSETS.map((a) => [a.id, a])));
  assert.match(line, /BLOCKING AND LAYERS/);
  assert.match(line, /the woman in the garnet coat \(2\.0 m from camera, center\)/);
  assert.doesNotMatch(line, /Elena/);
  const compiled = compileShotImage(buildContext(p, ASSETS, s));
  assert.match(compiled.prompt, /BLOCKING AND LAYERS/);
  assert.match(compiled.prompt, /foreground: the woman in the garnet coat/);
  assert.ok(planSvg(scene, resolved).includes("<svg"));
});

test("physical constraints flag overlap, unreachable travel, axis mismatch and camera height", () => {
  const s = shot({
    duration: 2,
    axisSide: "A",
    blocking: {
      before: [
        { assetId: elena.id, anchorId: "edge" },
        { assetId: "a_tomas", anchorId: "edge" },
      ],
      after: [{ assetId: elena.id, positionM: [14, 0, 2] }],
      camera: { positionM: [4, 9, 10], targetM: [4, 1, 0] },
    },
  });
  const p = project([s]);
  p.spatialScenes = [scene];
  const assets = Object.fromEntries(ASSETS.map((a) => [a.id, a]));
  const issues = resolveShotSpatial(p, s, assets)!.issues.map((i) => i.rule);
  assert.ok(issues.includes("blocking-overlap"));
  assert.ok(issues.includes("blocking-unreachable"));
  assert.ok(issues.includes("blocking-camera-height"));
  const ctx = buildContext(p, ASSETS, s);
  assert.ok(compileShotImage(ctx).issues.some((i) => i.rule === "blocking-overlap"));
});

test("projection handles points behind the camera and the proxy provider declares its limits", async () => {
  const camera = { positionM: [0, 1.5, 0] as [number, number, number], targetM: [0, 1.5, -5] as [number, number, number], focalLengthMm: 50, sensorWidthMm: 36 };
  assert.ok(Math.abs(projectPoint([1.8, 1.5, -5], camera).x - 1) < 1e-9);
  assert.equal(projectPoint([0, 1.5, 4], camera).visible, false);
  const rendered = await proxySpatialProvider.renderView({ scene });
  assert.equal(rendered.format, "svg");
  assert.equal(rendered.confidence, "schematic");
  assert.equal(rendered.depth, undefined);
  assert.equal(proxySpatialProvider.capabilities.reconstruction, false);
  assert.ok(rendered.limitations.length >= 2);
});

test("camera azimuth selects the nearest verified view only within a safe angle", () => {
  const make = (id: string, azimuth: number): SpatialView => ({
    id, assetId: anden.id, mediaId: id, name: id, view: "master", landmarks: "clock", azimuth, verified: true,
  });
  const p = project([shot()]);
  p.spatialViews = [make("east", 90), make("west", 270)];
  assert.equal(resolveLocationView(p, shot({ cameraAzimuth: 105 }), anden).verified?.id, "east");
  const far = resolveLocationView(p, shot({ cameraAzimuth: 180 }), anden);
  assert.equal(far.verified?.id, undefined);
  assert.equal(far.fallback, "selection");
});

test("composition strategy recommends set-first, edit-existing or refs-only without forcing spend", () => {
  const assets = Object.fromEntries(ASSETS.map((a) => [a.id, a]));
  const base = shot({ id: "base" });
  const edit = shot({ id: "edit", editOf: "base" });
  const p = project([base, edit]);
  assert.equal(compositionStrategy(p, edit, assets).mode, "edit-existing");
  const withSet = shot({ set: { ...base.keyframe!, id: "set1", mediaId: "m_set" }, setApproved: true });
  assert.deepEqual([compositionStrategy(p, withSet, assets).mode, compositionStrategy(p, withSet, assets).ready], ["set-first", true]);
  const fresh = compositionStrategy(p, shot(), assets);
  assert.deepEqual([fresh.mode, fresh.ready], ["set-first", false]);
  const noLocation = shot({ assetIds: ["a_elena"] });
  assert.equal(compositionStrategy(p, noLocation, assets).mode, "refs-only");
});

test("performance direction and motion transfer attach only when the video model has capacity", () => {
  const s = shot({
    performance: {
      style: "contained, naturalistic",
      entryPose: "weight on the back foot",
      beats: [{ atS: 1, action: "she turns her head toward the door", gaze: "the train door", expression: "guarded" }],
      transfer: { mediaId: "m_perf", govern: "motion", preserveIdentity: true },
    },
  });
  const p = project([s]);
  const seedance = compileShotVideo(buildContext(p, ASSETS, s), "bytedance/seedance-2-5");
  assert.ok(seedance.refVideos.includes("m_perf"));
  assert.match(seedance.prompt, /PERFORMANCE/);
  assert.match(seedance.prompt, /Performance reference @video1: it governs body motion and timing only/);
  assert.match(seedance.prompt, /Never use it for face, hair, identity or wardrobe/);
  const kling = compileShotVideo(buildContext(p, ASSETS, s), "kling/kling-4-5-preview");
  assert.ok(!kling.refVideos.includes("m_perf"));
  assert.ok(kling.issues.some((i) => i.rule === "performance-ref-budget"));
  assert.match(kling.prompt, /not attached/);
});

test("one continuous RGB take follows camera and cast blocking without locking screen sides", () => {
  const s = shot({ performance: { transfer: {mediaId:"rgb", govern:"motion", preserveIdentity:true} } });
  const p = project([s]);
  p.resources.push({id:"res_rgb", name:"Blocking", slug:"blocking", note:"", type:"video",mediaId:"rgb",createdAt:"",spatialMotionReference:{
    kind:"rgb",shotId:s.id,locationId:anden.id,format:"mp4",durationS:s.duration,fps:24,width:1280,height:720,
    sceneHash:"s",cameraHash:"c",blockingHash:"b",aspect:"16:9",provenance:"manual",providerId:"local"
  }});
  const v=compileShotVideo(buildContext(p, ASSETS,s),"bytedance/seedance-2-5");
  assert.deepEqual(v.refVideos,["rgb"]);
  assert.match(v.prompt, /^Follow @video1.*camera path/);
  assert.doesNotMatch(v.prompt, /No object moves before/);
  assert.ok(!v.issues.some(i => i.rule === 'ref-governance'));
  assert.doesNotMatch(v.prompt,/SCREEN POSITIONS:|body motion and timing only/);
});
