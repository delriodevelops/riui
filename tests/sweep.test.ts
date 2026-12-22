import { test } from "node:test";
import assert from "node:assert/strict";
import { compileSweep, secondForAngle, sweepDuration, SWEEP_ANGLES } from "@/lib/prompting/sweep";
import { resolveShotMentions } from "@/lib/prompting/mentions";
import { VIDEO_MODELS } from "@/lib/providers/catalog";
import type { Project } from "@/lib/domain/types";
import { ASSETS, anden, project as makeProject, shot as makeShot } from "./fixtures.ts";

const project = makeProject();
const assetMap = Object.fromEntries(ASSETS.map((a) => [a.id, a]));

const seedance = VIDEO_MODELS.find((m) => m.id === "bytedance/seedance-2-5")!;
const happywan = VIDEO_MODELS.find((m) => m.skill === "happydirector")!;

test("the sweep turns 360° from the master plate and preserves stationary landmarks", () => {
  const c = compileSweep(anden, seedance, project.bible);
  assert.equal(c.startFrame, anden.refs.find((r) => r.role === "plate")?.mediaId);
  assert.equal(c.duration, 5);
  assert.match(c.prompt, /360°/);
  assert.match(c.prompt, /72° every second/);
  assert.match(c.prompt, /NO ON-SCREEN TEXT/);
  assert.match(c.prompt, /No people, animals or moving traffic/);
  assert.match(c.prompt, /parked vehicle already in the opening plate stays exactly where it is/);
  assert.ok(!c.prompt.includes(anden.name), "never the asset's name");
  assert.ok(!c.prompt.includes("IF ANY OF THE BELOW"), "no negatives block in Seedance");
  assert.ok(!c.issues.some((i) => i.severity === "error"), JSON.stringify(c.issues));
});

test("a plate sweep keeps static geography and light without importing the film's action", () => {
  const { prompt, issues } = compileSweep(anden, seedance, {
    ...project.bible,
    geography: "A wall runs along the tracks. When it departs, the train moves north.",
    light: "Cool dawn. Light falls on her face.",
    look: "A low tracking shot and a still two-shot.",
  });
  assert.match(prompt, /PANNING ONLY/);
  assert.match(issues.find(i => i.rule === "safe-camera")?.message ?? "", /Comprueba los hitos/);
  assert.match(prompt, /No tilt, no roll, no push, no pull/);
  assert.match(prompt, /1\.25 s.*2\.5 s.*3\.75 s/);
  assert.match(prompt, /wall runs along the tracks/);
  assert.match(prompt, /Cool dawn/);
  assert.doesNotMatch(prompt, /departs|her face|tracking shot|two-shot|160 cm/);
});

test("HappyWan gets its closing block; a location without plate is warned", () => {
  assert.match(compileSweep(anden, happywan, project.bible).prompt, /IF ANY OF THE BELOW HAPPENS, THE SCENE IS WRONG:/);
  const bare = compileSweep({ ...anden, refs: [] }, seedance, project.bible);
  assert.equal(bare.startFrame, undefined);
  assert.equal(bare.issues[0].rule, "sweep-needs-plate");
});

test("angles map to seconds of a constant-speed pan, within the model's durations", () => {
  assert.deepEqual(SWEEP_ANGLES, [0, 45, 90, 135, 180, 225, 270, 315]);
  assert.equal(secondForAngle(180, 10), 5);
  assert.equal(secondForAngle(90, 8), 2);
  assert.equal(sweepDuration({ minDuration: 4, maxDuration: 6 }), 5);
  assert.equal(sweepDuration({ minDuration: 12, maxDuration: 20 }), 12);
});

test("an angle plate mentioned in a shot gives geography, never its framing", () => {
  const p: Project = {
    ...project,
    resources: [{ id: "res_1", slug: "anden-180", name: "Andén · contraplano", mediaId: "med_angle", type: "image", note: "the platform, facing 180° clockwise from its master view", sweep: { assetId: anden.id, angle: 180 }, createdAt: "" }],
  };
  const r = resolveShotMentions(p, assetMap, makeShot({ camera: "Seen against @anden-180, static." }));
  assert.equal(r.extraRefs.length, 1);
  assert.match(r.extraRefs[0].scope, /geography/);
  assert.match(r.extraRefs[0].scope, /framing is never reproduced/);
  assert.ok(!/backdrop/.test(r.extraRefs[0].scope));
  assert.match(r.shot.camera, /facing 180° clockwise/);
});
