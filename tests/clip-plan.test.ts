import test from "node:test";
import assert from "node:assert/strict";
import { buildContext, compileShotVideo } from "@/lib/prompting";
import { project, shot, ASSETS } from "./fixtures.ts";
import { planClips } from "@/lib/domain/clip-plan";

test("five shots fit in 26 seconds or split at a cut", () => {
  const times = [5,5,5,5,6];
  assert.deepEqual(planClips(times, 4, 30), [26]);
  assert.deepEqual(planClips(times, 4, 15), [15,11]);
  assert.deepEqual(planClips([8,5,2], 4, 13), [8,7]);
  assert.equal(planClips([31], 4, 30), null);
});

test("screen travel belongs to the moving cut and both frames can be omitted", () => {
  const s = shot({ fromKeyframe: false, useEndFrame: false, cuts: [5,5,5,5,6].map((duration,i) => ({
    duration, size:"PG", camera:"Locked-off", action:i===4?"The locomotive departs.":"She waits.",
    ...(i===4 ? { travel:"right" as const, mover:"the locomotive", landmark:"the columns" } : {})
  })) });
  s.endKeyframe = { ...s.keyframe!, id:"last", mediaId:"end", status:"done" };
  const ctx = buildContext(project([s]), ASSETS, s);
  const c = compileShotVideo(ctx, "bytedance/seedance-2-5");
  assert.match(c.prompt, /5 shots. Total 26 seconds/);
  assert.match(c.prompt, /SHOT 5 .*SCREEN LEFT TO SCREEN RIGHT.*the columns/);
  assert.match(c.prompt, /FINAL MOTION LOCK/);
  assert.doesNotMatch(c.prompt, /attached end frame/);
  assert.equal(c.endFrame, undefined);
  assert.equal(c.startFrame, undefined);
  for (const id of ["alibaba/happywan", "sand-ai/magi-2", "kling/kling-4"]) {
    const {prompt} = compileShotVideo(ctx, id);
    assert.match(prompt, /5 shots. Total 26 seconds/);
    assert.match(prompt, /SHOT 5 .*SCREEN LEFT TO SCREEN RIGHT/);
    assert.doesNotMatch(prompt, /no cuts|one continuous shot|or the take cuts/i);
  }
  s.cuts![4].action = "The locomotive moves right to left.";
  const conflict = compileShotVideo(buildContext(project([s]), ASSETS, s), "bytedance/seedance-2-5");
  assert.ok(conflict.issues.some(i => i.rule === "motion-conflict" && i.severity === "warning"));
  s.cuts![4].mover = "";
  const missing = compileShotVideo(buildContext(project([s]), ASSETS, s), "bytedance/seedance-2-5");
  assert.ok(missing.issues.some(i => i.rule === "motion-subject"));

});
