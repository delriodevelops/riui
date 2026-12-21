import { test } from "node:test";
import assert from "node:assert/strict";
import { continuityAt, carryLegacyStates, cutPositionGaps } from "@/lib/domain/continuity";
import type { StateEvent } from "@/lib/domain/continuity";
import { buildContext, compileFaceLock, compileSheet, compileShotImage, compileShotVideo } from "@/lib/prompting";
import { fitImageRefs, type RefSlot } from "@/lib/prompting/context";
import { ASSETS, elena, maleta, anden, tomas, shot, project } from "./fixtures";

const assets = Object.fromEntries(ASSETS.map((asset) => [asset.id, asset]));

test("character placement persists through an off-screen shot and reaches the next video", () => {
  const first = shot({ id: "pos-first", stateEvents: [{ entityId: elena.id, field: "placement", beat: "after", next: "Beside the stone bench near the canal", evidence: "She walks to the bench" }] });
  const away = shot({ id: "pos-away", assetIds: [tomas.id] });
  const returnShot = shot({ id: "pos-return", propStates: {} });
  const p = project([first, away, returnShot]);
  const c = compileShotVideo(buildContext(p, ASSETS, returnShot), "bytedance/seedance-2-6");
  assert.match(c.prompt, /Beside the stone bench near the canal/);
  assert.ok(!c.issues.some(i => i.rule === "continuity-event"));
  const crouching = { ...returnShot, propStates: { [elena.id]: "Bent beside the suitcase" } };
  const next = compileShotVideo(buildContext(p, ASSETS, crouching), "bytedance/seedance-2-6");
  assert.match(next.prompt, /Bent beside the suitcase/);
  assert.doesNotMatch(next.prompt, /Beside the stone bench near the canal/);
});

test("cut audit detects a jump on the same axis and respects resets and camera distances", () => {
  const before = shot({ endStates: { [elena.id]: "Y≈48 running north" } });
  const after = shot({ propStates: { [elena.id]: "Y=60 m running north" } });
  assert.deepEqual(cutPositionGaps(before, after, assets), [{ id: elena.id, axis: "Y", from: 48, to: 60 }]);
  assert.deepEqual(cutPositionGaps(before, { ...after, resetContinuity: true }, assets), []);
  for (const mark of ["Y=48 m", "X=60 m", "Camera 60 m away", "Y=48.5 m"]) {
    assert.deepEqual(cutPositionGaps(before, shot({ propStates: { [elena.id]: mark } }), assets), []);
  }
});
const transfer: StateEvent = { entityId: maleta.id, beat: "during", field: "holder", expected: elena.id, next: tomas.id, evidence: "Le pasa la maleta." };

test("a transfer persists through two off-screen shots and montage order has no effect", () => {
  const opening = shot({ id: "opening", stateEvents: [{ ...transfer, beat: "before", expected: undefined, next: elena.id }] });
  const handover = shot({ id: "handover", stateEvents: [transfer], stillBeat: "during", propStates: {} });
  const firstCut = shot({ id: "first-cut", assetIds: [tomas.id], propStates: {} });
  const secondCut = shot({ id: "second-cut", assetIds: [elena.id], propStates: {} });
  const end = shot({ id: "end", assetIds: [maleta.id, tomas.id], propStates: {} });
  const p = project([opening, handover, firstCut, secondCut, end]);
  p.edit = { order: [end.id, secondCut.id, opening.id, firstCut.id, handover.id] };

  const snapshots = continuityAt(p, handover, assets);
  assert.equal(snapshots.before[maleta.id].holder, elena.id);
  assert.equal(snapshots.during[maleta.id].holder, tomas.id);
  assert.equal(continuityAt(p, end, assets).before[maleta.id].holder, tomas.id);
  assert.match(compileShotImage(buildContext(p, assets, handover)).prompt, /Held by the man in the grey overcoat/);
  assert.match(compileShotVideo(buildContext(p, assets, handover)).prompt, /Held by the woman in the garnet coat/);
});

test("putting a prop inside a suitcase clears its human holder and persists containment", () => {
  const letter = { ...maleta, id: "letter", handle: "the cream envelope" };
  const lookup = { ...assets, [letter.id]: letter };
  const opening = shot({ id: "opening", assetIds: [letter.id, elena.id, maleta.id], stateEvents: [
    { entityId: letter.id, beat: "before", field: "holder", next: elena.id, evidence: "She holds the letter." },
  ] });
  const stow = shot({ id: "stow", assetIds: opening.assetIds, stateEvents: [
    { entityId: letter.id, beat: "during", field: "holder", expected: elena.id, next: null, evidence: "She puts it away." },
    { entityId: letter.id, beat: "during", field: "container", next: maleta.id, evidence: "Inside the suitcase pocket." },
  ] });
  const later = shot({ id: "later", assetIds: [maleta.id, elena.id] });
  const p = project([opening, stow, later]);
  const snapshot = continuityAt(p, later, lookup);
  assert.deepEqual(snapshot.before[letter.id], { holder: null, container: maleta.id });
  assert.deepEqual(snapshot.conflicts, []);
});

test("unknown prior state and contradictory restoration are separate, and do not advance the state", () => {
  const initial = shot({ id: "initial", stateEvents: [
    { ...transfer, field: "condition", expected: "intact", next: "broken", evidence: "La rompe." },
    { ...transfer, field: "condition", beat: "after", expected: undefined, next: "broken", evidence: "La maleta está rota." },
  ] });
  const later = shot({ id: "later", stateEvents: [{ ...transfer, field: "condition", beat: "before", expected: "intact", next: "intact", evidence: "Parecía intacta." }] });
  const reset = shot({ id: "flashback", resetContinuity: true, stateEvents: [{ ...transfer, field: "condition", beat: "before", expected: undefined, next: "intact" }] });
  const p = project([initial, later, reset]);
  const result = continuityAt(p, later, assets);
  assert.equal(result.before[maleta.id].condition, "broken");
  assert.deepEqual(result.conflicts.map((item) => item.reason), ["unconfirmed-precondition", "conflicting-precondition"]);
  assert.equal(continuityAt(p, reset, assets).before[maleta.id].condition, "intact");
});

test("legacy text persists within a place and stops at an explicit location change", () => {
  const street = { ...anden, id: "street" };
  const lookup = { ...assets, street };
  const start = shot({ id: "start", propStates: {}, endStates: { [maleta.id]: "under the clock" } });
  const invisible = shot({ id: "invisible", propStates: {} });
  const later = shot({ id: "later", propStates: {} });
  const change = shot({ id: "change", assetIds: [street.id, maleta.id], propStates: {} });
  const p = project([start, invisible, later, change]);
  assert.equal(carryLegacyStates(p, later, lookup).propStates[maleta.id], "under the clock");
  assert.equal(carryLegacyStates(p, change, lookup).propStates[maleta.id], undefined);
});

test("reference budgets prefer required roles and report requirements that cannot fit", () => {
  const slots: RefSlot[] = [
    { mediaId: "style", role: "style", scope: "palette" },
    { mediaId: "face", role: "face", scope: "identity" },
    { mediaId: "plate", role: "plate", scope: "place" },
  ];
  const issues: ReturnType<typeof compileShotImage>["issues"] = [];
  assert.deepEqual(fitImageRefs(slots, 2, issues).map((ref) => ref.mediaId), ["face", "plate"]);
  assert.deepEqual(fitImageRefs(slots, 1, issues).map((ref) => ref.mediaId), ["face"]);
  assert.equal(issues.length, 2);
  assert.match(issues[1].message, /necesita 2/);
  const compiled = compileShotImage(buildContext(project(), assets, shot()), "bytedance/seedream-5-5");
  assert(compiled.issues.some((issue) => issue.rule === "style-only-conditioning"));
  assert(compiled.refs[0].scope.includes("visual design only"));
  assert(compiled.refs[1].scope.includes("location's visual style only"));
  assert.match(compiled.prompt, /@image1[^\n]*: guide for this character's visual design only/);
  assert.match(compiled.prompt, /@image2[^\n]*: guide for the location's visual style only/);
  assert.match(compiled.issues.find((issue) => issue.rule === "style-only-conditioning")!.message, /no como imagen para copiar/);
});

test("dental reference is opt-in in both Castkit compilers and has no effect on a silent clip", () => {
  const dental = { ...elena, dentalReference: "slightly-parted" as const };
  for (const compile of [compileFaceLock, compileSheet]) {
    assert.match(compile(elena), /lips closed/);
    assert.equal(compile({ ...elena, dentalReference: "closed" }), compile(elena));
    assert.match(compile(dental), /natural sliver of upper teeth/);
  }
  const p = project();
  const closed = compileShotVideo(buildContext(p, assets, p.shots[0]));
  const exposed = compileShotVideo(buildContext(p, { ...assets, [elena.id]: dental }, p.shots[0]));
  assert.equal(exposed.prompt, closed.prompt);
  assert.match(exposed.prompt, /Nobody speaks/i);
});
