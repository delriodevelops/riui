import { test } from "node:test";
import assert from "node:assert/strict";
import { buildContext, compileShotImage, compileShotSetImage, compileShotVideo } from "@/lib/prompting";
import { ASSETS, anden, maleta, project, shot } from "./fixtures";

function scene(handle: string, state: string) {
  const object = { ...maleta, id: "vehicle", slug: "vehicle", name: handle, handle, description: handle, scale: "full size", refs: [{ role: "object" as const, mediaId: "vehicle-ref" }] };
  const s = shot({ keyframe: undefined, assetIds: [...shot().assetIds, object.id], propStates: { vehicle: state } });
  const p = project([s]);
  p.assetIds.push(object.id);
  const ctx = () => buildContext(p, [...ASSETS, object], s);
  return { p, s, ctx };
}

test("the train occupies the boarding track before the cast enters, with or without a start frame", () => {
  const { p, s, ctx } = scene("the steam train", "Stopped beside the platform.");
  p.bible.geography = "The platform edge is at y = -3 m and the train stands on the track beyond it.";
  s.camera = "Looking east, 25 m from the woman in the garnet coat.";
  const set = compileShotSetImage(ctx(), "bytedance/seedream-5-5");
  assert.deepEqual(set.refs.map(r => r.mediaId), ["m_plate", "vehicle-ref"]);
  assert.match(set.prompt, /zero people/);
  assert.doesNotMatch(set.prompt, /no trains|garnet|suitcase/i);
  for (const result of [set, compileShotImage(ctx()), compileShotVideo(ctx(), "bytedance/seedance-2-6")]) {
    assert.match(result.prompt, /wheels occupy/);
    assert.doesNotMatch(result.prompt, /track beyond it/);
  }
  s.set = { ...shot().keyframe!, mediaId: "built" };
  s.setApproved = false;
  assert.ok(!compileShotVideo(ctx()).refs.some(r => r.mediaId === "built"));
  s.setApproved = true;
  for (const result of [compileShotImage(ctx()), compileShotVideo(ctx())]) {
    assert.equal(result.refs[0].mediaId, "built");
    assert.ok(!result.refs.some(r => r.role === "plate"));
  }
  s.keyframe = shot().keyframe;
  const animation = compileShotVideo(ctx());
  assert.equal(animation.startFrame, "m_kf");
  assert.ok(!animation.refs.some(r => r.role === "set" || r.role === "plate"));
});

test("respect distant tracks, absent vehicles and tabletop miniatures", () => {
  const far = scene("train", "On the opposite track across the platform.");
  assert.doesNotMatch(compileShotSetImage(far.ctx()).prompt, /boarding step/);
  for (const { ctx } of [scene("toy train", "Beside the platform"), scene("bus", "Out of frame")]) {
    assert.deepEqual(compileShotSetImage(ctx()).refs.map(r => r.mediaId), ["m_plate"]);
  }
});

test("other locations keep their own vehicle, placement, and selected camera", () => {
  for (const [name, state] of [["the van", "Parked at the kerb"], ["the ferry", "Moored against the pier"]]) {
    const { ctx, s } = scene(name, state);
    s.view = "reverse";
    const set = compileShotSetImage(ctx());
    assert.ok(set.prompt.includes(state));
    assert.deepEqual(set.refs.map(r => r.mediaId), ["m_reverse", "vehicle-ref"]);
    assert.doesNotMatch(set.prompt, /boarding step/);
  }
});

test("warn if verified landmarks contradict the camera, keeping the user's selection", () => {
  const { ctx, s, p } = scene("train", "Standing beside the platform.");
  p.spatialViews = [{ id: "v", assetId: anden.id, name: "Place", mediaId: "verified", view: "master", verified: true, landmarks: "Track frame-left, columns frame-right" }];
  s.camera = "Track frame-right, columns frame-left.";
  const set = compileShotSetImage(ctx());
  assert.equal(set.refs[0].mediaId, "verified");
  assert.ok(set.issues.some(i => i.rule === "plate-camera-side"));
});

test("unknown prop uses a shared place state, moves, then reveals the clean site", () => {
  const { p, s, ctx } = scene("the amber membrane", "Blocking the opening.");
  const support = "Sealed across the stone arch, hiding the entire passage.";
  s.stateEvents = [{ entityId: "vehicle", field: "placement", beat: "before", next: support, evidence: "Script: sealed arch" }];
  const original = ctx();
  assert.match(compileShotSetImage(original).prompt, /Sealed across the stone arch/);
  assert.ok(original.siteStateKey);
  const legacy = { ...s, setApproved: true, set: { ...shot().keyframe!, mediaId: "legacy", params: {} } };
  assert.ok(compileShotImage(buildContext(p, original.assets, legacy)).refs.some(r => r.mediaId === "vehicle-ref"));
  const move = { ...s, id: "move", camera: "Lower angle.", stateEvents: [
    { entityId: "vehicle", field: "placement" as const, beat: "during" as const, expected: support, next: null, evidence: "Membrane detaches" },
    { entityId: "vehicle", field: "presence" as const, beat: "after" as const, next: "absent", evidence: "Carried away" },
  ] };
  const after = { ...s, id: "after", stateEvents: [] };
  p.shots.push(move, after);
  s.set = { ...shot().keyframe!, mediaId: "occupied", params: { siteStateKey: original.siteStateKey } };
  const context = (entry: typeof s) => buildContext(p, original.assets, entry);
  assert.equal(context(move).setMediaId, undefined);
  s.setApproved = true;
  assert.equal(context(move).sharedSetShotId, s.id);
  for (const result of [compileShotImage(context(move)), compileShotVideo(context(move))]) {
    assert.equal(result.refs[0].mediaId, "occupied");
    assert.ok(!result.refs.some(r => r.mediaId === "vehicle-ref" || r.role === "plate"));
  }
  assert.match(compileShotVideo(context(move)).prompt, /Reveal the surface/);
  assert.match(compileShotVideo(context({ ...move, keyframe: shot().keyframe })).prompt, /Reveal the surface/);
  assert.deepEqual(compileShotSetImage(context(after)).refs.map(r => r.mediaId), ["m_plate"]);
  assert.ok(!compileShotImage(context(after)).refs.some(r => ["vehicle-ref", "occupied"].includes(r.mediaId)));
  assert.equal(context({ ...move, lightState: "night" }).setMediaId, undefined);
  assert.equal(context({ ...move, view: "reverse" }).setMediaId, undefined);
  assert.equal(context({ ...move, resetContinuity: true }).setMediaId, undefined);
  assert.equal(context({ ...move, stillBeat: "after" }).setMediaId, undefined);
  assert.ok(context({ ...move, stateEvents: [{ ...move.stateEvents[0], expected: "wrong support" }] }).continuity?.conflicts.length);
});

test("a portable object explicitly overrides the legacy vehicle heuristic", () => {
  const { s, ctx } = scene("bus", "In the puppeteer's hand.");
  s.stateEvents = [{ entityId: "vehicle", field: "placement", beat: "before", next: null, evidence: "Handheld" }];
  assert.deepEqual(compileShotSetImage(ctx()).refs.map(r => r.mediaId), ["m_plate"]);
});
