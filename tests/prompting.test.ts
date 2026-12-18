import { test } from "node:test";
import assert from "node:assert/strict";
import { buildContext, compileShotImage, compileShotVideo, lintPrompt } from "@/lib/prompting";
import { ASSETS, project, shot } from "./fixtures.ts";

const ctx = (s = shot()) => buildContext(project([s]), ASSETS, s);

test("keyframe orders references: character, location for the view, prop", () => {
  const c = compileShotImage(ctx());
  assert.deepEqual(c.refs.map((r) => r.mediaId), ["m_sheet", "m_plate", "m_maleta"]);
  assert.equal(compileShotImage(ctx(shot({ view: "reverse" }))).refs[1].mediaId, "m_reverse");
});

test("keyframe never contains character names, carries text line, scale and absences", () => {
  const c = compileShotImage(ctx());
  assert.doesNotMatch(c.prompt, /Elena|Tomás/);
  assert.match(c.prompt, /NO ON-SCREEN TEXT/);
  assert.match(c.prompt, /knee-high, 60 cm wide/);
  assert.match(c.prompt, /the man in the grey overcoat is not visible in this shot: inside the train/i);
  assert.equal(c.issues.filter((i) => i.severity === "error").length, 0, JSON.stringify(c.issues));
});

test("edit shots compile as Target / Change / Protected on the base frame", () => {
  const base = shot({ id: "s0" });
  const edit = shot({ id: "s2", editOf: "s0", notes: "She lifts the suitcase handle" });
  const p = project([base, edit]);
  const c = compileShotImage(buildContext(p, ASSETS, edit));
  assert.equal(c.refs[0].role, "edit-base");
  assert.match(c.prompt, /TARGET:[\s\S]*CHANGE:[\s\S]*PROTECTED:/);
});

test("each video model gets its own skill", () => {
  const s = ctx();
  const seed = compileShotVideo(s, "bytedance/seedance-2-5");
  const wan = compileShotVideo(s, "alibaba/happywan");
  const magi = compileShotVideo(s, "sand-ai/magi-2");
  const kling = compileShotVideo(s, "kling/kling-4");
  assert.equal(seed.skill, "shotcaller");
  assert.doesNotMatch(seed.prompt, /IF ANY OF THE BELOW/);
  assert.match(wan.prompt, /IF ANY OF THE BELOW HAPPENS, THE SCENE IS WRONG:\nCAMERA/);
  assert.match(wan.prompt, /CONTINUITY — a second suitcase appears\./);
  assert.match(magi.prompt, /^SYNOPSIS:/);
  assert.doesNotMatch(magi.prompt, /\bgrain\b/i);
  assert.ok(magi.chars < 15000);
  assert.match(kling.prompt, /What never happens:.*a second suitcase appears/);
  assert.match(kling.prompt, /NO ON-SCREEN TEXT/);
  for (const c of [seed, wan, magi, kling]) {
    assert.doesNotMatch(c.prompt, /Elena|Tomás/, c.model);
    assert.match(c.prompt, /Locked-off camera/, c.model);
    assert.equal(c.startFrame, "m_kf");
    assert.equal(c.issues.filter((i) => i.severity === "error").length, 0, `${c.model}: ${JSON.stringify(c.issues)}`);
  }
});

test("shotcaller keeps at most four CRITICAL blocks plus the text block", () => {
  const c = compileShotVideo(ctx(), "bytedance/seedance-2-5");
  const critical = (c.prompt.match(/— CRITICAL:/g) ?? []).length;
  assert.ok(critical <= 5, `${critical}`);
});

test("silent shots say nobody speaks; dialogue shots carry the line and its audio", () => {
  assert.match(compileShotVideo(ctx(), "bytedance/seedance-2-5").prompt, /Nobody speaks/);
  const talking = shot({ dialogue: [{ assetId: "a_elena", line: "Ya no hace falta.", delivery: "quietly", audioMediaId: "m_line" }] });
  const c = compileShotVideo(ctx(talking), "bytedance/seedance-2-5");
  assert.match(c.prompt, /@image1 says, quietly: "Ya no hace falta\." Lip-sync exactly to @audio1/);
  assert.doesNotMatch(c.prompt, /Nobody speaks/);
  assert.deepEqual(c.refAudios, ["m_line"]);
  const k = compileShotVideo(ctx(talking), "kling/kling-4-5-preview");
  assert.deepEqual(k.refAudios, [], "models without audio refs get none");
});

test("video without keyframe is blocked", () => {
  const c = compileShotVideo(ctx(shot({ keyframe: undefined })));
  assert.ok(c.issues.some((i) => i.rule === "video-needs-keyframe" && i.severity === "error"));
});

test("linter catches the failures seen in the EL ANDÉN tests", () => {
  const rules = (prompt: string, extra = {}) =>
    lintPrompt({ prompt, kind: "video", skill: "shotcaller", names: ["Elena"], refCount: 1, ...extra }).map((i) => i.rule);
  assert.ok(rules("Elena waits.").includes("no-names"));
  assert.ok(rules("The suitcase stands beside her right boot.").includes("world-anchored"));
  assert.ok(rules("She buckles the strap.").includes("no-fine-motor"));
  assert.ok(rules("A steam train waits at the platform.").includes("measured-scale"));
  assert.ok(!rules("A steam train, 4.3 m tall, waits.").includes("measured-scale"));
  assert.ok(rules("Soft fog drifts across the platform.").includes("shotcaller-no-fog"));
  assert.ok(!rules("No fog anywhere.").includes("shotcaller-no-fog"));
  assert.ok(rules("The camera pulls back to reveal the station.").includes("safe-camera"));
  assert.ok(rules("5 SHOTS, hard cuts.").includes("one-shot-per-clip"));
  assert.ok(rules("x".repeat(15100), { skill: "magicut", videoModel: { promptLimit: 15000, tagCost: 0, label: "MAGI-2", minDuration: 4, maxDuration: 30 } }).includes("prompt-limit"));
});
