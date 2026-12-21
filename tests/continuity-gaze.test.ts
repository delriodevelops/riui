import { test } from "node:test";
import assert from "node:assert/strict";
import type { Generation, Shot } from "@/lib/domain/types";
import { carryLegacyStates } from "@/lib/domain/continuity";
import { scopeBibleToShot } from "@/lib/prompting/bible";
import { ShotInput } from "@/lib/assistant/tool-schemas";
import { buildContext, compileShotImage, compileShotSetImage, compileShotVideo } from "@/lib/prompting";
import { compileLocationPlate } from "@/lib/prompting/scenecraft";
import { ASSETS, anden, elena, maleta, project, shot, tomas } from "./fixtures.ts";

const assets = Object.fromEntries(ASSETS.map((asset) => [asset.id, asset]));
const elenaAtClock = "at 0 m under the clock, body facing east, eyes on the open coach door";
const placeState = (extra: Partial<Shot> = {}): Shot =>
  shot({ propStates: { [elena.id]: elenaAtClock, [maleta.id]: "upright under the clock" }, ...extra });
const done = (id: string, mediaId: string): Generation => ({
  id, kind: "image", provider: "mock", model: "m", prompt: "", refs: [], params: {}, status: "done", mediaId, createdAt: "2026-12-18T00:00:00.000Z",
});

test("bible scoping keeps a present character's gaze clause and drops the absent character and unrelated rules", () => {
  const s = placeState();
  const p = project([s]);
  p.bible.rules = [
    "Gaze line: the woman in the garnet coat waits directly under the station clock, her body and her eyes turned east along the platform toward the locomotive end, where the man in the grey overcoat is; she never turns to face the train broadside and never faces west. The man in the grey overcoat, further east, turns to look back west toward her.",
    "Fixed colours: the woman in the garnet coat GARNET, the man in the grey overcoat GREY.",
  ];
  const scoped = scopeBibleToShot(p.bible, buildContext(p, ASSETS, s));
  assert.match(scoped.rules[0], /eyes turned east along the platform toward the locomotive end/);
  assert.match(scoped.rules[0], /she never turns to face the train broadside and never faces west/);
  assert.doesNotMatch(scoped.rules[0], /man in the grey overcoat|turns to look back/);
  assert.ok(scoped.rules.every((rule) => !/man in the grey overcoat/i.test(rule)));
  assert.ok(!scoped.rules.some((rule) => /GREY/.test(rule)));
});

test("last known state carries forward without an endStates entry, but never carries absence or camera-relative prose", () => {
  const s1 = shot({
    id: "s1",
    propStates: {
      [elena.id]: elenaAtClock,
      [tomas.id]: "Not in this shot: further along the platform, out of frame and unseen",
    },
  });
  const s2 = shot({ id: "s2", slug: "s2", propStates: {} });
  const s3 = shot({ id: "s3", slug: "s3", assetIds: [tomas.id, anden.id], propStates: {} });
  const p = project([s1, s2, s3]);
  const next = carryLegacyStates(p, s2, assets);
  assert.equal(next.propStates[elena.id], elenaAtClock, "last known opening place stands in for a missing end state");
  assert.equal(next.propStates[tomas.id], undefined, "an absent character's opening prose is not carried forward");
  assert.equal(next.propStates[maleta.id], undefined, "a prop not in the shot is not carried into it");
  assert.equal(carryLegacyStates(p, s3, assets).propStates[tomas.id], undefined, "not-in-this-shot is not inherited when he enters");

  const cameraRelative = shot({ id: "c1", propStates: { [elena.id]: "Standing 20 m from camera, centre-right of frame, three-quarter back view", [maleta.id]: "upright" } });
  const after = shot({ id: "c2", slug: "c2", propStates: {} });
  const pc = project([cameraRelative, after]);
  assert.equal(carryLegacyStates(pc, after, assets).propStates[elena.id], undefined, "previous framing is not a world starting place");
});

test("fixed architecture from the description reaches plates; attached references carry the place without repeating the description", () => {
  const station = {
    ...anden,
    description: "The platform of an old train station, with iron columns and a glazed iron canopy; a full-size steam train of graphite coaches and a soot-black locomotive wait beside it.",
    scale: "80 m long and 6 m wide; canopy about 6 m high on columns every 8 m",
  };
  const mapAssets = { ...assets, [anden.id]: station };
  const p = project([placeState({ assetIds: [elena.id, anden.id, maleta.id] })]);
  p.bible.geography = "Master view: track and rails frame-left, wall and columns frame-right. Reverse view: track and rails frame-right, wall and columns frame-left.";
  const plate = compileLocationPlate(station, p.bible, "master");
  assert.match(plate, /iron columns and a glazed iron canopy/);
  assert.match(plate, /80 m long and 6 m wide/);
  assert.match(plate, /never add a second platform, an island or central platform, or an extra track/);
  assert.doesNotMatch(plate, /full-size steam train|soot-black locomotive/i);
  // With the plate attached, the image carries the look: the prompt must not re-describe it.
  const set = compileShotSetImage(buildContext(p, mapAssets, p.shots[0]));
  assert.doesNotMatch(set.prompt, /iron columns and a glazed iron canopy/i);
  assert.match(set.prompt, /FIXED PLACE — CRITICAL: The attached location reference is the exact place/);
  assert.match(set.prompt, /80 m long and 6 m wide/);
  assert.match(set.prompt, /never add a second platform, an island or central platform, or an extra track/);
  const keyframe = compileShotImage(buildContext(p, mapAssets, p.shots[0]));
  assert.doesNotMatch(keyframe.prompt, /iron columns and a glazed iron canopy/i);
  assert.match(keyframe.prompt, /FIXED PLACE — CRITICAL: The attached location reference is the exact place/);
  // Without a plate the description is the only source of the architecture.
  const bareAssets = { ...mapAssets, [anden.id]: { ...station, refs: [] } };
  assert.match(compileShotSetImage(buildContext(p, bareAssets, p.shots[0])).prompt, /FIXED PLACE — CRITICAL:[^\n]*The platform of an old train station, with iron columns and a glazed iron canopy/);
  assert.match(compileShotImage(buildContext(p, bareAssets, p.shots[0])).prompt, /FIXED PLACE — CRITICAL:[^\n]*The platform of an old train station, with iron columns and a glazed iron canopy/);
  const seedance = compileShotVideo(buildContext(p, mapAssets, { ...p.shots[0], keyframe: undefined, fromKeyframe: undefined }), "bytedance/seedance-2-6");
  assert.match(seedance.prompt, /governs the location's architecture, fixed landmarks, their spatial relationships/);
  assert.match(seedance.prompt, /Resolve explicit conflicts with the written geography/);
  assert.doesNotMatch(seedance.prompt, /never add a second platform, an island or central platform, or an extra track/);
});

test("cast placement and eyelines travel as a critical block in stills and every video skill", () => {
  const s = placeState({ propStates: { [elena.id]: elenaAtClock, [maleta.id]: "upright under the clock", [tomas.id]: "inside his coach, unseen" } });
  const p = project([s]);
  const img = compileShotImage(buildContext(p, ASSETS, s));
  assert.match(img.prompt, /WHO IS WHERE — CRITICAL: the woman in the garnet coat: at 0 m under the clock, body facing east, eyes on the open coach door\./);
  assert.match(img.prompt, /the man in the grey overcoat is not visible in this shot: inside his coach, unseen/i);

  const seed = compileShotVideo(buildContext(p, ASSETS, s), "bytedance/seedance-2-6");
  assert.match(seed.prompt, /WHERE THEY ARE — CRITICAL: the woman in the garnet coat: at 0 m under the clock, body facing east, eyes on the open coach door\./);
  assert.ok(!/@image1 = [^\n]*eyes on the open coach door/.test(seed.prompt), "state is not repeated in ASSETS");
  assert.ok(seed.prompt.split("\n").some((line) => line.includes("WHERE THEY ARE — CRITICAL") && line.includes("man in the grey overcoat is not in this shot")));

  for (const model of ["alibaba/happywan", "sand-ai/magi-2", "kling/kling-4"]) {
    const c = compileShotVideo(buildContext(p, ASSETS, s), model);
    assert.match(c.prompt, /the woman in the garnet coat: at 0 m under the clock, body facing east, eyes on the open coach door\./, model);
    assert.match(c.prompt, /nobody turns to face the camera/i, model);
  }

  const withSet = placeState({ set: done("set1", "m_set"), setApproved: true });
  const cast = compileShotImage(buildContext(project([withSet]), ASSETS, withSet));
  assert.match(cast.prompt, /WHO IS WHERE — CRITICAL: the woman in the garnet coat: at 0 m under the clock/);
});

test("Seedance writes the bible's gaze rule for the present character and omits the absent one from it", () => {
  const s = placeState();
  const p = project([s]);
  p.bible.rules = [
    "Gaze line: the woman in the garnet coat waits directly under the station clock, her body and her eyes turned east along the platform toward the locomotive end, where the man in the grey overcoat is; she never turns to face the train broadside and never faces west. The man in the grey overcoat, further east, turns to look back west toward her.",
  ];
  const v = compileShotVideo(buildContext(p, ASSETS, s), "bytedance/seedance-2-6");
  const eyeLine = v.prompt.split("\n").find((line) => line.startsWith("EYELINES — WHERE THEY LOOK:")) ?? "";
  assert.match(eyeLine, /the woman in the garnet coat waits directly under the station clock/);
  assert.match(eyeLine, /eyes turned east along the platform toward the locomotive end/);
  assert.doesNotMatch(eyeLine, /man in the grey overcoat/);
});

test("screen-direction contradictions and missing reverse geography are warned without false positives", () => {
  const bible = {
    ...project().bible,
    geography: "Master view: the train and rails on frame-left, wall and columns on frame-right. Reverse view: the train and rails on frame-right, wall and columns on frame-left.",
  };
  const bad = placeState({ action: "The locomotive stands at frame-right while the woman waits.", propStates: { [elena.id]: elenaAtClock, [maleta.id]: "upright under the clock" } });
  const p = project([bad]);
  p.bible = bible;
  const badIssues = compileShotImage(buildContext(p, ASSETS, bad)).issues.filter((i) => i.rule === "side-contradiction");
  assert.equal(badIssues.length, 1);
  assert.match(badIssues[0].message, /izquierda.*derecha/);

  const good = placeState({ action: "The locomotive stands at frame-left while the woman waits." });
  const p2 = project([good]);
  p2.bible = bible;
  assert.equal(compileShotImage(buildContext(p2, ASSETS, good)).issues.filter((i) => i.rule === "side-contradiction").length, 0);

  // "track-side platform edge, centre-right of frame" is framing, not a landmark placed on a side.
  const framing = placeState({ propStates: { [elena.id]: "standing 2 m from the track-side platform edge, centre-right of frame, body facing east, eyes on the train", [maleta.id]: "upright" } });
  const p3 = project([framing]);
  p3.bible = bible;
  assert.equal(compileShotImage(buildContext(p3, ASSETS, framing)).issues.filter((i) => i.rule === "side-contradiction").length, 0);

  const reverseState = "at the clock, body facing west, eyes on the coach door";
  const revBad = shot({ view: "reverse", action: "The train is at frame-left in the reverse view.", propStates: { [elena.id]: reverseState, [maleta.id]: "upright" } });
  const pr = project([revBad]);
  pr.bible = bible;
  assert.ok(compileShotImage(buildContext(pr, ASSETS, revBad)).issues.some((i) => i.rule === "side-contradiction"));
  const revGood = { ...revBad, action: "The train is at frame-right in the reverse view." };
  const pr2 = project([revGood]);
  pr2.bible = bible;
  assert.ok(!compileShotImage(buildContext(pr2, ASSETS, revGood)).issues.some((i) => i.rule === "side-contradiction"));

  const noReverse = project([{ ...revGood, action: "The woman waits; the train is at frame-right." }]);
  noReverse.bible = { ...bible, geography: "Master view: the train and rails on frame-left, wall and columns on frame-right." };
  assert.ok(compileShotImage(buildContext(noReverse, ASSETS, noReverse.shots[0])).issues.some((i) => i.rule === "reverse-geography"));
});

test("reverse plates carry provenance; an unproven reverse warns and a verified view or derivedFrom clears it", () => {
  const s = shot({ view: "reverse", propStates: { [elena.id]: "at the clock, body facing west, eyes on the coach door", [maleta.id]: "upright" } });
  const p = project([s]);
  assert.ok(compileShotImage(buildContext(p, ASSETS, s)).issues.some((i) => i.rule === "reverse-provenance"));

  const proven = { ...anden, refs: [{ role: "plate" as const, mediaId: "m_plate", view: "master" }, { role: "reverse" as const, mediaId: "m_reverse", view: "reverse", derivedFrom: "m_plate" }] };
  const provenAssets = { ...assets, [anden.id]: proven };
  assert.ok(!compileShotImage(buildContext(p, provenAssets, s)).issues.some((i) => i.rule === "reverse-provenance"));

  const verified = project([s]);
  verified.spatialViews = [{ id: "v_rev", assetId: anden.id, mediaId: "m_reverse", name: "Contraplano verificado", view: "reverse", landmarks: "train right, columns left", verified: true }];
  assert.ok(!compileShotImage(buildContext(verified, ASSETS, s)).issues.some((i) => i.rule === "reverse-provenance"));
});

test("reverse sets state the mirror explicitly, with a reverse plate or falling back to the master plate", () => {
  const s = shot({ view: "reverse", propStates: { [elena.id]: "at the clock, body facing west, eyes on the coach door", [maleta.id]: "upright" } });
  const p = project([s]);
  const withReverse = compileShotSetImage(buildContext(p, ASSETS, s));
  assert.match(withReverse.prompt, /the attached image is the same place already seen from the opposite side/);
  assert.match(withReverse.prompt, /do not mirror it back/);

  const onlyMaster = { ...assets, [anden.id]: { ...anden, refs: [{ role: "plate" as const, mediaId: "m_plate", view: "master" }] } };
  const fallback = compileShotSetImage(buildContext(p, onlyMaster, s));
  assert.match(fallback.prompt, /this is the opposite side of the attached master view/);
  assert.match(fallback.prompt, /Left and right swap/);
  const keyframe = compileShotImage(buildContext(p, onlyMaster, s));
  assert.match(keyframe.refs.find((r) => r.role === "plate")?.scope ?? "", /there is no reverse plate/);
});

test("lint asks for a place and a gaze on every character and the assistant can store end states", () => {
  const bareBible = (p: ReturnType<typeof project>) => {
    p.bible.geography = "The clock hangs at 0 m; the train door is 12 m down the platform.";
    p.bible.rules = ["Exactly one suitcase exists"];
  };
  const noPlace = shot({ propStates: { [maleta.id]: "upright" } });
  const p1 = project([noPlace]);
  bareBible(p1);
  assert.ok(compileShotImage(buildContext(p1, ASSETS, noPlace)).issues.some((i) => i.rule === "cast-placed"));

  const noGaze = shot({ propStates: { [elena.id]: "at the clock", [maleta.id]: "upright" } });
  const p2 = project([noGaze]);
  bareBible(p2);
  assert.ok(compileShotImage(buildContext(p2, ASSETS, noGaze)).issues.some((i) => i.rule === "cast-facing"));

  const withGaze = shot({ propStates: { [elena.id]: "at the clock, eyes on the open coach door", [maleta.id]: "upright" } });
  const p3 = project([withGaze]);
  bareBible(p3);
  assert.ok(!compileShotImage(buildContext(p3, ASSETS, withGaze)).issues.some((i) => i.rule === "cast-facing"));

  const parsed = ShotInput.parse({ endStates: { [elena.id]: "at the coach door, looking back at the clock" } });
  assert.deepEqual(parsed.endStates, { [elena.id]: "at the coach door, looking back at the clock" });
});
