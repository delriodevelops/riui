import { test } from "node:test";
import type { Asset, Generation } from "@/lib/domain/types";
import assert from "node:assert/strict";
import { blockingIssues, buildContext, compileShotEndImage, compileShotImage, compileShotVideo, compileVoiceSheet, lintPrompt, voiceSheetTiming } from "@/lib/prompting";
import { ASSETS, elena, maleta, project, shot } from "./fixtures.ts";
import { prepareIntakePrompts } from "@/lib/prompting/intake";
import type { IntakePlan } from "@/lib/intake/intake";

const ctx = (s = shot()) => buildContext(project([s]), ASSETS, s);

test("intake prepares visual fields and inferred timings without rewriting the source", () => {
  const plan: IntakePlan = {
    summary: "", questions: [], resources: [], script: "Elena espera.",
    assets: [{ kind: "character", name: "Elena", handle: elena.handle, files: [] }],
    bible: { geography: "Elena faces east." },
    shots: [{ title: "Elena", size: "PM", description: "Elena espera.", action: "Elena holds @elena.",
      duration: 3, assets: [], propStates: {}, endStates: {} }],
  };
  prepareIntakePrompts(plan, "bytedance/seedance-2-6", plan.script!);
  assert.equal(plan.shots[0].duration, 4);
  assert.equal(plan.shots[0].description, plan.script);
  assert.equal(plan.shots[0].action, `${elena.handle} holds @elena.`);
  assert.equal(plan.bible?.geography, `${elena.handle} faces east.`);
  plan.shots[0].duration = 3;
  prepareIntakePrompts(plan, "bytedance/seedance-2-6", "Plano de 3 segundos");
  assert.equal(plan.shots[0].duration, 3);
});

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

test("Seedream 5.5 is the default shot model and addresses each style reference by its @image tag", () => {
  const c = compileShotImage(ctx(), "bytedance/seedream-5-5");
  assert.equal(c.model, "bytedance/seedream-5-5");
  assert.match(c.prompt, /@image1 — the woman in the garnet coat: guide for this character's visual design only — face, hair and outfit follow the attached reference unchanged/);
  assert.match(c.prompt, /@image2[^\n]*: guide for the location's visual style only/);
  assert.match(c.prompt, /@image3[^\n]*: this is the visual reference for this object\. Preserve its appearance\. Its position and state are specified in the shot/);
});

test("attached references carry the look; stills and videos do not re-describe them", () => {
  const still = compileShotImage(ctx()).prompt;
  assert.doesNotMatch(still, /dark hair in a low bun|long garnet wool coat/i);
  assert.doesNotMatch(still, /1940s stone station platform/i);
  assert.doesNotMatch(still, /One brown leather suitcase with a single strap/i);
  assert.match(still, /the woman in the garnet coat/);
  assert.match(still, /knee-high, 60 cm wide/);
  assert.match(still, /standing upright on the stone/);
  for (const model of ["bytedance/seedance-2-5", "alibaba/happywan", "sand-ai/magi-2", "kling/kling-4"]) {
    const prompt = compileShotVideo(ctx(), model).prompt;
    assert.doesNotMatch(prompt, /dark hair in a low bun|long garnet wool coat|1940s stone station platform|One brown leather suitcase with a single strap/i, model);
    assert.ok(!compileShotVideo(ctx(), model).issues.some((issue) => issue.rule === "reference-redescription"), model);
  }
  assert.match(compileShotVideo(ctx(), "bytedance/seedance-2-5").prompt, /Size: knee-high, 60 cm wide/);

  // Without references, the asset description is the only source of its look and must be written.
  const bare = ASSETS.map((asset) => ({ ...asset, refs: [] }));
  const bareProject = project([shot()]);
  assert.match(compileShotImage(buildContext(bareProject, bare, shot())).prompt, /dark hair in a low bun/);
  for (const model of ["bytedance/seedance-2-5", "alibaba/happywan", "sand-ai/magi-2", "kling/kling-4"])
    assert.match(compileShotVideo(buildContext(bareProject, bare, shot()), model).prompt, /dark hair in a low bun/, model);
});

test("the linter flags a prompt that re-describes an attached reference", () => {
  const description = "A woman with dark hair in a low bun and a long garnet wool coat.";
  const flagged = lintPrompt({
    prompt: `@image1 = ${description}`, kind: "image", skill: "scenecraft", names: ["Elena"], refCount: 1,
    referenceDescriptions: [{ name: "Elena", description }],
  });
  assert.ok(flagged.some((issue) => issue.rule === "reference-redescription"));
  const clean = lintPrompt({
    prompt: "@image1 — the woman in the garnet coat: 100% this face, hair and outfit; the coat stays buttoned.",
    kind: "image", skill: "scenecraft", names: ["Elena"], refCount: 1,
    referenceDescriptions: [{ name: "Elena", description }],
  });
  assert.ok(!clean.some((issue) => issue.rule === "reference-redescription"));
  assert.ok(!compileShotImage(ctx()).issues.some((issue) => issue.rule === "reference-redescription"));
});

test("the character sheet leans on its attached face and outfit references without repeating the description", async () => {
  const { compileAssetRef } = await import("@/lib/prompting/assets");
  const withRefs = { ...elena, refs: [{ role: "face" as const, mediaId: "m_face" }, { role: "outfit" as const, mediaId: "m_outfit" }] };
  const sheet = compileAssetRef(withRefs, "sheet");
  assert.deepEqual(sheet.refs, ["m_face", "m_outfit"]);
  assert.doesNotMatch(sheet.prompt, /dark hair in a low bun|long garnet wool coat/i);
  assert.match(sheet.prompt, /The face, skin and hair come from the attached face reference; the outfit comes from the attached outfit reference/);
  assert.ok(!sheet.issues.some((issue) => issue.rule === "reference-redescription"));
});

test("final frames and chained start frames compile with the right attachments and instructions", () => {
  const first = shot({
    id: "s1",
    endAction: "She lifts her chin and looks east toward the open coach door.",
    endStates: { [elena.id]: "at 0 m under the clock, eyes on the open coach door", [maleta.id]: "upright at her feet" },
    endKeyframe: { ...shot().keyframe!, id: "g_end1", mediaId: "m_end1" },
  });
  const second = shot({
    id: "s2", slug: "s2", title: "Plano 2", chainFromPrevious: true, keyframe: undefined, approved: false,
    endKeyframe: { ...shot().keyframe!, id: "g_end2", mediaId: "m_end2" },
  });
  const p = project([first, second]);
  const end = compileShotEndImage(buildContext(p, ASSETS, first));
  assert.match(end.prompt, /last frame of the shot/);
  assert.match(end.prompt, /She lifts her chin and looks east toward the open coach door/);
  assert.match(end.prompt, /eyes on the open coach door/);
  assert.equal(end.kind, "image");

  const video = compileShotVideo(buildContext(p, ASSETS, second), "bytedance/seedance-2-5");
  assert.equal(video.startFrame, "m_end1", "the chained shot starts on the previous final frame");
  assert.equal(video.endFrame, "m_end2");
  assert.match(video.prompt, /THE END FRAME — CRITICAL/);
  assert.ok(!video.issues.some((issue) => issue.rule === "video-needs-keyframe"), "a chained start frame counts as a start frame");
  assert.ok(video.trace.references.some((ref) => ref.tag === "start-frame" && ref.mediaId === "m_end1"));
  assert.ok(video.trace.references.some((ref) => ref.tag === "end-frame" && ref.mediaId === "m_end2"));

  // Without chainFromPrevious and without its own keyframe, the second shot still asks for a keyframe.
  const loose = compileShotVideo(buildContext(project([first, shot({ id: "s2", slug: "s2b", keyframe: undefined, approved: false })]), ASSETS, shot({ id: "s2", slug: "s2b", keyframe: undefined, approved: false })), "bytedance/seedance-2-5");
  assert.ok(loose.issues.some((issue) => issue.rule === "video-needs-keyframe"));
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
  assert.match(c.prompt, /@image1 says, quietly: "Ya no hace falta\." \(@audio1\)/);
  assert.match(c.prompt, /Each line lip-syncs exactly to the @audio after it/);
  assert.doesNotMatch(c.prompt, /Nobody speaks/);
  assert.deepEqual(c.refAudios, ["m_line"]);
  const k = compileShotVideo(ctx(talking), "kling/kling-4-5-preview");
  assert.deepEqual(k.refAudios, [], "models without audio refs get none");
});

test("video without keyframe is allowed with a warning and builds the place from the plate", () => {
  const c = compileShotVideo(ctx(shot({ keyframe: undefined })), "bytedance/seedance-2-5");
  assert.ok(c.issues.some((i) => i.rule === "video-needs-keyframe" && i.severity === "warning"));
  assert.equal(blockingIssues(c.issues).length, 0);
  assert.ok(c.refs.some((r) => r.role === "plate"), "the plate travels when there is no start frame");
  assert.doesNotMatch(c.prompt, /attached start frame/);
  assert.match(c.prompt, /THE PLACE — CRITICAL/);
  const withFrame = compileShotVideo(ctx(), "bytedance/seedance-2-5");
  assert.ok(!withFrame.refs.some((r) => r.role === "plate"), "with a start frame the plate stays out");
});

test("only what the provider would reject blocks a generation", () => {
  const issues = lintPrompt({ prompt: "Elena waits. x".padEnd(15100, "x"), kind: "video", skill: "magicut", names: ["Elena"], refCount: 1, videoModel: { promptLimit: 15000, tagCost: 0, label: "MAGI-2", minDuration: 4, maxDuration: 30 } as never, duration: 5 });
  assert.deepEqual(blockingIssues(issues).map((i) => i.rule), ["prompt-limit"]);
});

test("Spanish in a prompt is flagged; quoted dialogue is not", () => {
  const rules = (prompt: string) => lintPrompt({ prompt, kind: "video", skill: "shotcaller", names: [], refCount: 0 }).map((i) => i.rule);
  assert.ok(rules("La mujer espera bajo el reloj con una maleta para el tren. No music.").includes("english-prompt"));
  assert.ok(!rules('She says: "Ya no hace falta, para qué con los años." No music.').includes("english-prompt"));
  assert.ok(!rules("The woman waits under the clock. No music.").includes("english-prompt"));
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

test("linter applies what the 1,507-generation prompt sample teaches", () => {
  const lint = (prompt: string, extra = {}) => lintPrompt({ prompt, kind: "video", skill: "shotcaller", names: [], refCount: 1, ...extra });
  const rules = (prompt: string, extra = {}) => lint(prompt, extra).map((i) => i.rule);
  // music, dialogue script and addressee
  assert.ok(rules("A woman waits. NO ON-SCREEN TEXT.").includes("no-music"));
  assert.ok(!rules("A woman waits. No music.").includes("no-music"));
  const talk = 'She says: "Ya no hace falta." No music.';
  assert.ok(rules(talk).includes("dialogue-script"));
  assert.ok(rules(talk).includes("dialogue-addressee"));
  assert.ok(!rules(`${talk} Spoken exactly as written, nothing improvised. Spoken to the man at the door, never to the camera.`).some((r) => r.startsWith("dialogue-")));
  // doors and reference governance
  assert.ok(rules("The coach door is ajar. No music.").includes("door-spec"));
  assert.ok(!rules("Exactly one door, hinged on its left edge. No music.").includes("door-spec"));
  assert.ok(rules("@image1 stands still. No music.").includes("ref-governance"));
  assert.ok(!rules("@image1 governs her face and outfit only. No music.").includes("ref-governance"));
  // story smoke is allowed when declared as a physical thing
  assert.ok(!rules("THE SMOKE IS REAL — heavy, never thin. No music.").includes("shotcaller-no-fog"));
  // CRITICAL: more than 4 is a note, more than 8 a warning
  const crit = (n: number) => Array.from({ length: n }, (_, i) => `BLOCK ${i} — CRITICAL: x.`).join(" ") + " No music.";
  assert.equal(lint(crit(5)).find((i) => i.rule === "shotcaller-max-critical")?.severity, "info");
  assert.equal(lint(crit(9)).find((i) => i.rule === "shotcaller-max-critical")?.severity, "warning");
  // multi-shot timing header and density
  assert.ok(rules("3 shots. Total 10 seconds — shot 1 runs 0–3s, shot 2 runs 3–6s, shot 3 runs 6–10s. No music.", { duration: 10 }).every((r) => !r.startsWith("multishot")));
  assert.ok(rules("3 shots. Total 10 seconds — shot 1 runs 0–3s, shot 2 runs 3–6s, shot 3 runs 6–9s. No music.", { duration: 10 }).includes("multishot-timing"));
  assert.ok(rules("11 shots. Total 30 seconds. No music.").includes("multishot-density"));
  assert.ok(rules("2 shots. Total 9 seconds — shot 1 runs 0–1s, shot 2 runs 1–9s. No music.").includes("multishot-density"));
  assert.ok(rules("2 shots. Total 9 seconds — shot 2 runs 1–4s, shot 1 runs 4–9s. No music.").includes("multishot-timing"));
});

test("compiled video prompts carry the prompt sample locks: governance, script, eyelines, causality", () => {
  const talking = shot({ dialogue: [{ assetId: "a_elena", line: "Ya no hace falta.", audioMediaId: "m_line" }] });
  for (const model of ["bytedance/seedance-2-5", "alibaba/happywan", "sand-ai/magi-2", "kling/kling-4"]) {
    const c = compileShotVideo(ctx(talking), model);
    const rules = c.issues.map((i) => i.rule);
    for (const r of ["no-music", "dialogue-script", "dialogue-addressee", "ref-governance"]) assert.ok(!rules.includes(r), `${model}: ${r} — ${c.prompt.slice(0, 200)}`);
    assert.match(c.prompt, /No object moves before a hand or a body has touched it/, model);
  }
});

test("each shot gets only its own light state; plates and refs get the first one", async () => {
  const { lightFor } = await import("@/lib/prompting/light");
  const bible = { light: "Night, clear sky.", lightStates: [{ name: "lanterns on", light: "Amber paper lanterns glow over the canal." }, { name: "lanterns off", light: "Every lantern is dark; only cold blue moonlight." }] };
  assert.equal(lightFor(bible), "Night, clear sky. Amber paper lanterns glow over the canal.");
  assert.equal(lightFor(bible, { lightState: "Lanterns OFF" }), "Night, clear sky. Every lantern is dark; only cold blue moonlight.");
  assert.equal(lightFor(bible, { lightState: "nope" }), lightFor(bible), "unknown names fall back to the first state");
  assert.equal(lightFor({ light: "Dawn." }), "Dawn.");
});

test("a transition light state lets the video prompt change the light", async () => {
  const { lightIsFixed } = await import("@/lib/prompting/light");
  const bible = { lightStates: [{ name: "on", light: "Lit." }, { name: "going out", light: "Lit at 0 s, dark by 4 s.", transition: true }] };
  assert.equal(lightIsFixed(bible, { lightState: "on" }), true);
  assert.equal(lightIsFixed(bible, { lightState: "going out" }), false);
  const p = project([shot({ lightState: "going out" })]);
  p.bible = { ...p.bible, ...bible, light: "Night." };
  const v = compileShotVideo(buildContext(p, ASSETS, p.shots[0]), "bytedance/seedance-2-5").prompt;
  assert.match(v, /Lit at 0 s, dark by 4 s/);
  assert.ok(!/never change/.test(v), v);
  const refsOnly = { ...p.shots[0], fromKeyframe: false };
  assert.match(compileShotVideo(buildContext(p, ASSETS, refsOnly)).prompt, /LIGHT OVERRIDE: apply the shot's LIGHT instructions/);
});

test("with two or more people nobody freezes: the prompt says so and the linter names who has no action", () => {
  const both = shot({
    assetIds: ["a_elena", "a_tomas", "a_anden"],
    action: "@tomas steps down from the train and walks toward camera.",
  });
  const v = compileShotVideo(ctx(both)).prompt;
  assert.match(v, /Nobody waits frozen while another acts/);
  const issues = compileShotVideo(ctx(both)).issues.filter((i) => i.rule === "everyone-acts");
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /Elena/);

  const alive = shot({
    assetIds: ["a_elena", "a_tomas", "a_anden"],
    action: "@tomas steps down from the train; @elena breathes out, lifts her chin and takes half a step toward him at 2 s.",
  });
  assert.equal(compileShotVideo(ctx(alive)).issues.filter((i) => i.rule === "everyone-acts").length, 0);

  const solo = compileShotVideo(ctx(shot())).prompt;
  assert.doesNotMatch(solo, /Nobody waits frozen/);
});

test("a keyframe of a timed action shows only its first instant", () => {
  const timed = compileShotImage(ctx(shot({ action: "She waits under the clock; at 2 s she turns toward the train." }))).prompt;
  assert.match(timed, /opening frame of the shot, at 0 s/);
  const plain = compileShotImage(ctx(shot())).prompt;
  assert.doesNotMatch(plain, /opening frame of the shot/);
});

test("a keyframe leads with the camera, frames groups like a film and drops sound rules", () => {
  const group = shot({
    assetIds: ["a_elena", "a_tomas", "a_anden"],
    camera: "High angle from 4 m, looking down the platform, static.",
    action: "@tomas steps down from the train; @elena turns toward him.",
  });
  const c = ctx(group);
  c.project.bible.rules = ["Exactly one clock on the wall.", "Audio is diegetic only: no music."];
  const p = compileShotImage(c).prompt;
  assert.ok(p.indexOf("CAMERA: High angle from 4 m") < p.indexOf("IN THE FRAME:"));
  assert.match(p, /never in a flat row facing the lens/);
  assert.match(p, /Exactly one clock on the wall/);
  assert.doesNotMatch(p, /diegetic/);
  assert.doesNotMatch(compileShotImage(ctx(shot())).prompt, /COMPOSITION:/);
});

test("the reverse plate spells out the mirror: sides swap and the far end goes behind camera", async () => {
  const { compileLocationPlate } = await import("@/lib/prompting/scenecraft");
  const { anden } = await import("./fixtures.ts");
  const bible = { ...project().bible, geography: "Wall on the LEFT, train on the RIGHT; in the reverse view they mirror." };
  const rev = compileLocationPlate(anden, bible, "reverse");
  assert.match(rev, /REVERSE VIEW — CRITICAL/);
  assert.match(rev, /behind the camera, out of frame/);
  assert.match(rev, /in the reverse view they mirror/);
  const master = compileLocationPlate(anden, bible, "master");
  assert.doesNotMatch(master, /REVERSE VIEW/);
});

test("the set is the plate seen from the shot's camera, empty; the keyframe then adds the cast to it", async () => {
  const { compileShotSetImage } = await import("@/lib/prompting");
  const s = shot({ assetIds: ["a_elena", "a_tomas", "a_anden"], camera: "Low angle from 1 m, 2 m left of the axis.", action: "@tomas steps down; @elena turns toward him." });
  const set = compileShotSetImage(ctx(s));
  assert.deepEqual(set.refs.map((r) => r.mediaId), ["m_plate"]);
  assert.match(set.prompt, /CAMERA: Low angle from 1 m/);
  assert.match(set.prompt, /THE SET IS EMPTY/);
  assert.doesNotMatch(set.prompt, /steps down/);

  const withSet = { ...s, set: { id: "g1", kind: "image", provider: "mock", model: "m", prompt: "", refs: [], params: {}, status: "done", mediaId: "m_set", createdAt: "" } } as typeof s;
  const k = compileShotImage(ctx(withSet));
  assert.equal(k.refs[0].mediaId, "m_set");
  assert.ok(!k.refs.some((r) => r.mediaId === "m_plate"), "the plate is already inside the set");
  assert.match(k.prompt, /^Edit the first attached image\. It is the set of this shot/);
  assert.match(k.prompt, /PROTECTED: the place/);
  assert.match(k.prompt, /steps down/);
});

test("a shot can be animated without its keyframe: no start frame, and the prompt and linter say so", () => {
  const kf: Generation = { id: "k1", kind: "image", provider: "mock", model: "m", prompt: "", refs: [], params: {}, status: "done", mediaId: "m_kf", createdAt: "" };
  const withKf = shot({ keyframe: { ...kf }, set: { ...kf, id: "set", mediaId: "m_set" }, approved: true });
  const a = compileShotVideo(ctx(withKf));
  assert.equal(a.startFrame, "m_kf");
  const refsOnly = compileShotVideo(ctx({ ...withKf, fromKeyframe: false }));
  assert.equal(refsOnly.startFrame, undefined);
  assert.ok(refsOnly.refs.some((r) => r.mediaId === "m_plate"));
  assert.ok(!refsOnly.refs.some((r) => r.mediaId === "m_set"));
  assert.doesNotMatch(refsOnly.prompt, /attached start frame/);
  assert.ok(refsOnly.issues.some((i) => i.rule === "video-needs-keyframe"));
});

test("shot calling: a clip with cuts gets a timed header, a lens and camera per shot and hard cuts; stills open on the first cut", () => {
  const s = shot({
    assetIds: ["a_elena", "a_tomas", "a_anden"],
    action: "",
    cuts: [
      { size: "PG", camera: "Handheld, chest height, walking backwards in front of them.", lens: "54° (40mm)", duration: 4, action: "@elena and @tomas walk and laugh." },
      { size: "PP", camera: "Static, close on her.", duration: 3.5, action: "@elena turns her head back over her shoulder; @tomas keeps walking beside her." },
    ],
  });
  const v = compileShotVideo(ctx(s)).prompt;
  assert.match(v, /^2 shots\. Total 7\.5 seconds — shot 1 runs 0\.0–4\.0s, shot 2 runs 4\.0–7\.5s\. Hard cuts/);
  assert.match(v, /SHOT 1 \(0\.0–4\.0s, wide shot, 54° \(40mm\)\): Handheld[^\n]*walk and laugh/);
  assert.match(v, /SHOT 2 \(4\.0–7\.5s,[^\n]*Locked-off camera[^\n]*turns her head/);
  assert.doesNotMatch(v, /tripod/);
  // The sides follow the place across cuts, not the first frame; the bible's look reaches the clip.
  assert.match(v, /carry each character's last position in the location into the next cut/);
  assert.doesNotMatch(v, /side of the frame they take in the first frame/);
  const p = project([s]);
  p.bible.look = "Shot handheld throughout.";
  assert.match(compileShotVideo(buildContext(p, ASSETS, s)).prompt, /\nLOOK: Shot handheld throughout\./);
  assert.ok(!compileShotVideo(ctx(s)).issues.some((i) => i.rule.startsWith("multishot")), JSON.stringify(compileShotVideo(ctx(s)).issues));
  const still = compileShotImage(ctx(s)).prompt;
  assert.match(still, /walk and laugh/);
  assert.doesNotMatch(still, /over her shoulder/);
});

test("a plate can have a light-state variant: it is an edit of the base, and shots in that light use it", async () => {
  const { compileAssetRef } = await import("@/lib/prompting/assets");
  const { anden } = await import("./fixtures.ts");
  const bible = { ...project().bible, lightStates: [{ name: "on", light: "Lamps on." }, { name: "off", light: "Every lamp is dark." }] };
  const v = compileAssetRef(anden, "plate", bible, "off");
  assert.deepEqual(v.refs, ["m_plate"]);
  assert.match(v.prompt, /CHANGE: only the light — Every lamp is dark/);
  assert.match(v.prompt, /PROTECTED: the place itself/);
  const lit = { ...anden, refs: [{ role: "plate" as const, mediaId: "m_off", view: "master", light: "off" }, ...anden.refs] };
  const assets = { ...ASSETS, [anden.id]: lit };
  const p = { ...project([]), bible };
  const dark = shot({ lightState: "off", fromKeyframe: false });
  const on = shot({ lightState: "on", fromKeyframe: false });
  const refsOf = (s: ReturnType<typeof shot>) => compileShotVideo(buildContext({ ...p, shots: [s] }, assets, s)).refs.map((r) => r.mediaId);
  assert.ok(refsOf(dark).includes("m_off") && !refsOf(dark).includes("m_plate"));
  assert.ok(refsOf(on).includes("m_plate") && !refsOf(on).includes("m_off"));
  assert.equal(compileAssetRef(lit, "reverse", bible).refs[0], "m_plate", "the reverse is built from the base plate, not the variant");
});

test("voicesheet stage 7: two panels timed from the voice video, the pangram lip-synced, no names", () => {
  const voiced: Asset = {
    ...elena,
    refs: [{ role: "sheet", mediaId: "m_sheet" }, { role: "face", mediaId: "m_face" }],
    voice: { provider: "upload", design: "Female, young adult, native Castilian Spanish accent, quick and decisive.", sample: "[cheerful] ¡Qué bien! [whispers] Mira, ven.", clipMediaId: "m_clip", videoMediaId: "m_vv" },
  };
  assert.deepEqual(voiceSheetTiming(11), { t: 11, n: 5, first: 3 });
  assert.deepEqual(voiceSheetTiming(14), { t: 14, n: 7, first: 2 });
  const p = compileVoiceSheet(voiced, 11);
  assert.match(p, /^Two side-by-side panels, total 11 seconds\. The LEFT panel is a montage of 5 shots/);
  assert.match(p, /attached voice recording in @video1, in Castilian Spanish/);
  assert.match(p, /"¡Qué bien! Mira, ven\."/, "the mouth forms the untagged pangram");
  assert.match(p, /"bien", "mira"/, "closed-lip consonants are named");
  assert.match(p, /@image2 = face and bone structure only/);
  assert.match(p, /sole and complete audio source/);
  assert.ok(p.includes("NO ON-SCREEN TEXT — CRITICAL"));
  assert.doesNotMatch(p, /Elena/);
  assert.equal(blockingIssues(lintPrompt({ prompt: p, kind: "video", skill: "shotcaller", names: ["Elena"], refCount: 2, duration: 11 })).length, 0);
});

test("a generated voice sheet replaces the black voice video and never governs the outfit", () => {
  const line = { assetId: "a_elena", line: "Ya no hace falta.", audioMediaId: "m_line" };
  const withSheet = { ...ASSETS, a_elena: { ...elena, voice: { provider: "upload", design: "", sample: "", videoMediaId: "m_vv", sheetVideoMediaId: "m_vs" } } };
  const c = compileShotVideo(buildContext(project([shot({ dialogue: [line] })]), withSheet, shot({ dialogue: [line] })), "bytedance/seedance-2-6");
  assert.deepEqual(c.refVideos, ["m_vs"]);
  assert.match(c.prompt, /@video1 is a video character reference of @image1: it governs the face, hair, voice, expression and way of performing dialogue — never the outfit/);
  const plain = { ...ASSETS, a_elena: { ...elena, voice: { provider: "upload", design: "", sample: "", videoMediaId: "m_vv" } } };
  const b = compileShotVideo(buildContext(project([shot({ dialogue: [line] })]), plain, shot({ dialogue: [line] })), "bytedance/seedance-2-6");
  assert.deepEqual(b.refVideos, ["m_vv"]);
  assert.doesNotMatch(b.prompt, /video character reference/);
});

test("a light plate edit carries no people or in-frame things, so nothing is added to the empty place", async () => {
  const { placeOnly } = await import("@/lib/prompting/assets");
  const out = placeOnly("Every paper lantern is dark. Faces sit in cool shadow. No warm light near the friends except the two lantern eyes of the steel fox when it is in frame. The stone is damp");
  assert.equal(out, "Every paper lantern is dark. The stone is damp.");
});

test("a reverse light plate drops light anchored to master-view landmarks", async () => {
  const { reverseOnly } = await import("@/lib/prompting/assets");
  assert.equal(reverseOnly("Night, clear sky. Moonlight from high behind the torii. Far beyond the torii, lamps glow. The stone is damp."), "Night, clear sky. The stone is damp.");
});

test("a light plate can relight another light's variant instead of the base", async () => {
  const { compileAssetRef } = await import("@/lib/prompting/assets");
  const place = { ...ASSETS[0], kind: "location" as const, refs: [{ role: "reverse" as const, mediaId: "m_base", view: "reverse" }, { role: "reverse" as const, mediaId: "m_off", view: "reverse", light: "off" }] };
  const bible = { lightStates: [{ name: "on", light: "The lanterns glow." }, { name: "off", light: "The lanterns are dark." }] };
  assert.deepEqual(compileAssetRef(place as any, "reverse", bible as any, "on", "off").refs, ["m_off"]);
  assert.deepEqual(compileAssetRef(place as any, "reverse", bible as any, "off").refs, ["m_base"]);
});

test("a carried prop links the character's outfit and the prop image both ways", async () => {
  const { compileAssetRef, carries } = await import("@/lib/prompting/assets");
  const base = ASSETS[0];
  const woman = { ...base, id: "c1", kind: "character" as const, slug: "ana", description: "A woman. A cream instant camera hangs at her chest.", locks: [], refs: [{ role: "face" as const, mediaId: "m_face" }, { role: "outfit" as const, mediaId: "m_outfit" }] };
  const camera = { ...base, id: "p1", kind: "prop" as const, slug: "camara", handle: "the cream instant camera", description: "A camera.", locks: [], refs: [{ role: "object" as const, mediaId: "m_cam" }] };
  assert.ok(carries(woman as any, camera as any));
  const outfit = compileAssetRef(woman as any, "outfit", undefined, undefined, undefined, [camera as any]);
  assert.deepEqual(outfit.refs, ["m_face", "m_cam"]);
  assert.match(outfit.prompt, /The cream instant camera is exactly the object in its attached image/);
  const prop = compileAssetRef(camera as any, "object", undefined, undefined, undefined, [woman as any]);
  assert.deepEqual(prop.refs, ["m_outfit"]);
  assert.match(prop.prompt, /^Copy the cream instant camera exactly as the person carries it/);
  assert.deepEqual(compileAssetRef(camera as any, "object").refs, [], "with no carrier it is drawn from text");
});

test("shotcaller fits the model's prompt limit by dropping generic blocks, never the shot's data", async () => {
  const { fitPrompt } = await import("../src/lib/prompting/video");
  const build = (drop: Set<string>) => ["DATA".repeat(10), drop.has("atmosphere") ? "" : "A".repeat(50), drop.has("physics") ? "" : "P".repeat(50)].join("");
  assert.equal(fitPrompt(build, { promptLimit: 200 }).length, 140, "under the limit nothing goes");
  assert.equal(fitPrompt(build, { promptLimit: 100 }).length, 90, "atmosphere goes first");
  assert.equal(fitPrompt(build, { promptLimit: 50 }).length, 40, "the shot's own data stays even when it does not fit");
});

test("voice videos stay out of clips when the project turns voice sheets off", () => {
  const talking = shot({ dialogue: [{ assetId: "a_elena", line: "Ya no hace falta.", audioMediaId: "m_line" }] });
  const c0 = ctx(talking);
  c0.assets.a_elena = { ...c0.assets.a_elena, voice: { videoMediaId: "m_voice" } } as never;
  assert.deepEqual(compileShotVideo(c0, "bytedance/seedance-2-5").refVideos, ["m_voice"]);
  c0.project.settings = { ...c0.project.settings, voiceSheets: false };
  const off = compileShotVideo(c0, "bytedance/seedance-2-5");
  assert.deepEqual(off.refVideos, []);
  assert.doesNotMatch(off.prompt, /@video/);
  assert.deepEqual(off.refAudios, ["m_line"], "the line still goes by its audio");
});

test("Seedance gets the bible's side rules and where each one ends; the next shot starts there", () => {
  const two = { assetIds: ["a_elena", "a_tomas", "a_anden"], propStates: {} };
  const s1 = shot({ id: "s1", ...two, propStates: { a_elena: "at the clock, 0 m", a_tomas: "2 m toward the train" }, endStates: { a_elena: "at the train door, 12 m", a_tomas: "beside her, nearer the edge" } });
  const s2 = shot({ id: "s2", slug: "s2", ...two });
  const p = project([s1, s2]);
  p.bible = { ...p.bible, rules: [...p.bible.rules, "Seen toward the train, the woman stays on the left and the man on the right."] };
  const v1 = compileShotVideo(buildContext(p, ASSETS, s1), "bytedance/seedance-2-6");
  assert.match(v1.prompt, /SCREEN POSITIONS:[^\n]*woman stays on the left and the man on the right/);
  assert.doesNotMatch(v1.prompt, /THE OBJECTS[^\n]*woman stays on the left/, "the side rule goes once");
  assert.match(v1.prompt, /WHERE EACH ONE ENDS — CRITICAL: by the last frame, [^\n]*at the train door, 12 m/);
  const c2 = buildContext(p, ASSETS, s2);
  assert.equal(c2.shot.propStates.a_elena, "at the train door, 12 m", "s2 starts where s1 left her");
  assert.match(compileShotVideo(c2, "bytedance/seedance-2-6").prompt, /WHERE THEY ARE — CRITICAL: the woman in the garnet coat: at the train door, 12 m\./);
  assert.ok(!compileShotVideo(c2, "bytedance/seedance-2-6").issues.some((i) => i.rule === "cast-placed"));
});

test("silent clips are not flagged as improvised dialogue just because the look mentions the script", () => {
  const s = shot({ dialogue: [] });
  const p = project([s]);
  p.bible = { ...p.bible, look: "Photoreal film look as described in the script." };
  const issues = compileShotVideo(buildContext(p, ASSETS, s), "bytedance/seedance-2-5").issues;
  assert.ok(!issues.some((i) => i.rule === "dialogue-script"));
  assert.ok(!issues.some((i) => i.rule === "dialogue-addressee"));
});

test("a cast of two with no start place gets a warning", () => {
  const s = shot({ assetIds: ["a_elena", "a_tomas", "a_anden"], propStates: { a_elena: "at the clock" } });
  const issues = compileShotVideo(buildContext(project([s]), ASSETS, s), "bytedance/seedance-2-6").issues;
  const w = issues.find((i) => i.rule === "cast-placed");
  assert.ok(w && w.severity === "warning");
  assert.match(w.message, /Tomás|tomas/i);
});
