import { test } from "node:test";
import assert from "node:assert/strict";
import type { Asset, Generation, Resource, VisualVariant } from "@/lib/domain/types";
import type { StateEvent } from "@/lib/domain/continuity";
import {
  buildContext,
  compileShotImage,
  compileShotRepair,
  compileShotSetImage,
  compileShotVideo,
  hashPrompt,
  TRACE_SCHEMA,
  type Compiled,
  type PromptTrace,
  type TraceSource,
} from "@/lib/prompting";
import { ASSETS, anden, elena, maleta, project, shot, tomas } from "./fixtures.ts";

const assets = Object.fromEntries(ASSETS.map((asset) => [asset.id, asset])) as Record<string, Asset>;
const ctxOf = (s = shot()) => buildContext(project([s]), ASSETS, s);
const src = (trace: PromptTrace, key: string): TraceSource => {
  const entry = trace.sources.find((source) => source.key === key);
  assert.ok(entry, `missing source ${key}; available: ${trace.sources.map((source) => source.key).join(", ")}`);
  return entry;
};
const done = (id: string, mediaId: string): Generation => ({
  id,
  kind: "image",
  provider: "mock",
  model: "m",
  prompt: "",
  refs: [],
  params: {},
  status: "done",
  mediaId,
  createdAt: "2026-12-18T00:00:00.000Z",
});

/** Every attachment, in provider order: @imageN → start frame → @audioN → @videoN. */
function assertReferences(c: Compiled): void {
  const t = c.trace;
  const expected = [
    ...c.refs.map((_, i) => `@image${i + 1}`),
    ...(c.startFrame ? ["start-frame"] : []),
    ...c.refAudios.map((_, i) => `@audio${i + 1}`),
    ...c.refVideos.map((_, i) => `@video${i + 1}`),
  ];
  assert.deepEqual(t.references.map((ref) => ref.tag), expected, "attachments are listed in exact order");
  c.refs.forEach((ref, i) => {
    const entry = t.references[i];
    assert.equal(entry.kind, "image");
    assert.equal(entry.mediaId, ref.mediaId);
    assert.equal(entry.role, ref.role);
    assert.equal(entry.assetId, ref.assetId);
    assert.equal(entry.scope, ref.scope);
    assert.ok(entry.scope.length > 0);
    const origin =
      ref.role === "edit-base" ? "edit-base" : ref.role === "set" ? "set" : ref.role === "extra" ? "mention" : "asset";
    assert.equal(entry.origin, origin, `${entry.tag} origin`);
  });
  if (c.startFrame) {
    const entry = t.references[c.refs.length];
    assert.equal(entry.kind, "start-frame");
    assert.equal(entry.mediaId, c.startFrame);
    assert.equal(entry.role, "start-frame");
    assert.equal(entry.origin, "keyframe");
    assert.match(entry.scope, /keyframe/);
  }
  c.refAudios.forEach((mediaId, i) => {
    const entry = t.references[c.refs.length + (c.startFrame ? 1 : 0) + i];
    assert.equal(entry.kind, "audio");
    assert.equal(entry.mediaId, mediaId);
    assert.equal(entry.role, "audio");
    assert.equal(entry.origin, "dialogue");
    assert.match(entry.scope, /lip-sync/);
  });
  c.refVideos.forEach((mediaId, i) => {
    const entry = t.references[c.refs.length + (c.startFrame ? 1 : 0) + c.refAudios.length + i];
    assert.equal(entry.kind, "video");
    assert.equal(entry.mediaId, mediaId);
    assert.equal(entry.role, "voice");
    assert.ok(entry.origin === "voice" || entry.origin === "voice-sheet");
  });
  assert.equal(t.references.length, c.refs.length + (c.startFrame ? 1 : 0) + c.refAudios.length + c.refVideos.length, "no attachment is missing");
}

/* ----------------------------------------------------------------------------------------------
 * Baselines captured from the compilers BEFORE trace.ts was added. If a prompt is meant to change,
 * these constants must be updated deliberately; the trace must never alter prompt text or refs.
 * -------------------------------------------------------------------------------------------- */

test("fixture prompts and reference order are unchanged: baseline hashes, refs and start frames", () => {
  const p = project();
  const s = p.shots[0];
  const image = compileShotImage(buildContext(p, ASSETS, s), "google/nano-banana-pro");
  const set = compileShotSetImage(buildContext(p, ASSETS, s), "google/nano-banana-pro");
  const seed = compileShotVideo(buildContext(p, ASSETS, s), "bytedance/seedance-2-5");
  const wan = compileShotVideo(buildContext(p, ASSETS, s), "alibaba/happywan");
  const magi = compileShotVideo(buildContext(p, ASSETS, s), "sand-ai/magi-2");
  const kling = compileShotVideo(buildContext(p, ASSETS, s), "kling/kling-4");

  const talk = shot({ dialogue: [{ assetId: "a_elena", line: "Ya no hace falta.", delivery: "quietly", audioMediaId: "m_line" }] });
  const voiced = { ...elena, voice: { provider: "upload", design: "Female, young adult.", sample: "", videoMediaId: "m_vv", sheetVideoMediaId: "m_vs" } };
  const voicedAssets = { ...assets, [elena.id]: voiced };
  const talkVideo = compileShotVideo(buildContext(project([talk]), voicedAssets, talk), "bytedance/seedance-2-6");

  const base = shot({ id: "s0" });
  const edit = shot({ id: "s2", editOf: "s0", notes: "She lifts the suitcase handle" });
  const repaired = compileShotRepair(
    buildContext(project([base, edit]), ASSETS, edit),
    { generationId: "g1", target: "the woman standing still", change: "she lifts the suitcase handle", protect: "everyone else" },
    "google/nano-banana-pro",
  );

  const rows: { name: string; c: Compiled; hash: string; refs: string[]; startFrame?: string }[] = [
    { name: "keyframe", c: image, hash: "fnv1a64:242079dffdb0093d", refs: ["m_sheet", "m_plate", "m_maleta"] },
    { name: "set", c: set, hash: "fnv1a64:d2c69ec661d887d1", refs: ["m_plate"] },
    { name: "shotcaller", c: seed, hash: "fnv1a64:ae7926f1efc602ad", refs: ["m_sheet", "m_maleta"], startFrame: "m_kf" },
    { name: "happydirector", c: wan, hash: "fnv1a64:3a8c173a35c132bc", refs: ["m_sheet", "m_maleta"], startFrame: "m_kf" },
    { name: "magicut", c: magi, hash: "fnv1a64:0c1570ec6fe6db1b", refs: ["m_sheet", "m_maleta"], startFrame: "m_kf" },
    { name: "motion", c: kling, hash: "fnv1a64:904a075a8b495b9d", refs: ["m_sheet", "m_maleta"], startFrame: "m_kf" },
    { name: "talk", c: talkVideo, hash: "fnv1a64:31b095d33d633f28", refs: ["m_sheet", "m_maleta"], startFrame: "m_kf" },
    { name: "repair", c: repaired, hash: "fnv1a64:815c1ea42ee73cda", refs: ["m_kf", "m_sheet", "m_plate", "m_maleta"] },
  ];

  for (const row of rows) {
    assert.equal(row.c.trace.promptHash, row.hash, `${row.name}: prompt text changed`);
    assert.equal(hashPrompt(row.c.prompt), row.hash, `${row.name}: promptHash is not the hash of the prompt`);
    assert.equal(row.c.chars, row.c.prompt.length);
    assert.deepEqual(row.c.refs.map((ref) => ref.mediaId), row.refs, `${row.name}: reference order changed`);
    assert.equal(row.c.startFrame, row.startFrame, `${row.name}: start frame changed`);
    assertReferences(row.c);
    assert.equal(row.c.trace.schema, TRACE_SCHEMA);
    assert.deepEqual(row.c.trace.issues, row.c.issues, `${row.name}: trace.issues mirrors Compiled.issues`);
  }
  assert.deepEqual(talkVideo.refAudios, ["m_line"]);
  assert.deepEqual(talkVideo.refVideos, ["m_vs"]);
});

test("trace header and keyframe sources: character description, shot specs, bible fields actually used", () => {
  const c = compileShotImage(ctxOf(), "google/nano-banana-pro");
  const t = c.trace;
  assert.equal(t.schema, 1);
  assert.equal(t.kind, "image");
  assert.equal(t.model, "google/nano-banana-pro");
  assert.equal(t.skill, "scenecraft");
  assert.equal(t.target, "keyframe");
  assert.equal(t.shotId, "s1");
  assert.match(t.promptHash, /^fnv1a64:[0-9a-f]{16}$/);

  // The character travels as an attached sheet: its description is not repeated.
  const description = src(t, "asset:a_elena.description");
  assert.equal(description.status, "unused");
  assert.match(String(description.value), /dark hair in a low bun/);
  assert.equal(src(t, "asset:a_elena.locks").status, "used");
  assert.equal(src(t, "asset:a_maleta.scale").status, "used");
  assert.equal(src(t, "asset:a_elena.handle").status, "used");

  // scene specification: the action/camera/lens/size produce the still; description is shadowed by action.
  for (const field of ["action", "camera", "lens", "size", "propStates.a_maleta", "propStates.a_tomas"])
    assert.equal(src(t, `shot:s1.${field}`).status, "used", field);
  const shadowed = src(t, "shot:s1.description");
  assert.equal(shadowed.status, "unused");
  assert.match(shadowed.note ?? "", /action takes precedence/);
  assert.equal(src(t, "shot:s1.duration").status, "unused");

  // bible: light, geography and the count rule are in the still; forbidden/logline are not.
  assert.equal(src(t, "bible.light").status, "used");
  assert.equal(src(t, "bible.geography").status, "used");
  assert.equal(src(t, "bible.rules[0]").status, "used");
  assert.equal(src(t, "bible.logline").status, "unused");
  assert.equal(src(t, "bible.forbidden[0]").status, "unused");

  // The attached plate carries the place's look; its description is not repeated, only scale/layout.
  assert.equal(src(t, "asset:a_anden.description").status, "unused");
  assert.equal(src(t, "asset:a_anden.refs").status, "used");
  assert.ok(src(t, "asset:a_anden.refs").note?.includes("@image2"));
  // absent characters contribute handle + state, not their description.
  assert.equal(src(t, "asset:a_tomas.handle").status, "used");
  assert.equal(src(t, "asset:a_tomas.description").status, "unused");
});

test("description is a fallback only when the action is empty, in stills and videos", () => {
  const empty = shot({ action: "", description: "Elena espera bajo el reloj." });
  const still = compileShotImage(ctxOf(empty));
  assert.equal(src(still.trace, "asset:a_elena.description").status, "unused");
  const desc = src(still.trace, "shot:s1.description");
  assert.equal(desc.status, "fallback");
  assert.ok(desc.affects?.includes("prompt"));
  assert.equal(src(still.trace, "shot:s1.action").status, "unused");
  assert.ok(still.prompt.includes("Elena espera bajo el reloj"));

  const video = compileShotVideo(ctxOf(empty), "bytedance/seedance-2-5");
  assert.equal(src(video.trace, "shot:s1.description").status, "fallback");
  assert.equal(src(video.trace, "shot:s1.action").status, "unused");
  assert.ok(video.prompt.includes("Elena espera bajo el reloj"));
});

test("each video skill traces its own field use: logline only in magicut, no descriptions in motion, look/forbidden where written", () => {
  const withLook = project();
  withLook.bible.look = "Shot handheld throughout.";
  withLook.bible.rules = ["Exactly one suitcase exists", "The woman stays on the left and the man on the right."];
  const ctx = (s = shot()) => buildContext(withLook, ASSETS, s);

  const seed = compileShotVideo(ctx(), "bytedance/seedance-2-5");
  assert.equal(src(seed.trace, "asset:a_elena.description").status, "unused");
  assert.equal(src(seed.trace, "shot:s1.action").status, "used");
  assert.equal(src(seed.trace, "bible.look").status, "used");
  assert.equal(src(seed.trace, "bible.forbidden[0]").status, "used");
  assert.equal(src(seed.trace, "bible.logline").status, "unused");
  assert.equal(src(seed.trace, "asset:a_anden.description").status, "unused");
  // one character in frame: the side rule does not reach SCREEN POSITIONS; the suitcase has no prop state here.
  const side = src(seed.trace, "bible.rules[1]");
  assert.equal(side.status, "unused");
  assert.match(side.note ?? "", /two or more characters/);
  assert.match(seed.prompt, /LOOK: Shot handheld throughout\./);

  const magi = compileShotVideo(ctx(), "sand-ai/magi-2");
  assert.equal(src(magi.trace, "bible.logline").status, "used");
  assert.equal(src(magi.trace, "bible.look").status, "unused");
  assert.equal(src(magi.trace, "bible.geography").status, "used");
  assert.equal(src(magi.trace, "bible.forbidden[0]").status, "used");
  assert.match(magi.prompt, /A farewell on a station platform/);

  const kling = compileShotVideo(ctx(), "kling/kling-4");
  assert.equal(src(kling.trace, "asset:a_elena.description").status, "unused");
  assert.equal(src(kling.trace, "asset:a_maleta.description").status, "unused");
  assert.equal(src(kling.trace, "asset:a_maleta.scale").status, "unused");
  assert.equal(src(kling.trace, "asset:a_elena.locks").status, "used");
  assert.equal(src(kling.trace, "bible.geography").status, "unused");
  assert.equal(src(kling.trace, "bible.look").status, "unused");
  assert.equal(src(kling.trace, "bible.logline").status, "unused");
  assert.equal(src(kling.trace, "bible.rules[0]").status, "used");
  assert.equal(src(kling.trace, "bible.forbidden[0]").status, "used");
  assert.equal(src(kling.trace, "shot:s1.lens").status, "unused");
  assert.equal(src(kling.trace, "shot:s1.size").status, "unused");

  const wan = compileShotVideo(ctx(), "alibaba/happywan");
  assert.equal(src(wan.trace, "asset:a_elena.description").status, "unused");
  assert.equal(src(wan.trace, "bible.look").status, "used");
  assert.equal(src(wan.trace, "bible.logline").status, "unused");
  assert.equal(src(wan.trace, "bible.rules[1]").status, "used");
});

test("the set compiler only claims the plate, camera, light, geography and look it reads", () => {
  const s = shot();
  const set = compileShotSetImage(buildContext(project([s]), ASSETS, s));
  assert.equal(src(set.trace, "asset:a_anden.description").status, "unused", "the attached plate carries the place's look; the set does not repeat the description");
  assert.equal(src(set.trace, "asset:a_anden.refs").status, "used");
  assert.equal(src(set.trace, "asset:a_anden.handle").status, "used");
  assert.equal(src(set.trace, "asset:a_elena.description").status, "unused");
  assert.equal(src(set.trace, "shot:s1.action").status, "unused");
  assert.equal(src(set.trace, "shot:s1.camera").status, "used");
  assert.equal(src(set.trace, "shot:s1.lens").status, "used");
  assert.equal(src(set.trace, "shot:s1.view").status, "used");
  assert.equal(src(set.trace, "bible.geography").status, "used");
  assert.equal(src(set.trace, "bible.light").status, "used");
  assert.equal(src(set.trace, "bible.rules[0]").status, "unused");
  assert.equal(src(set.trace, "bible.forbidden[0]").status, "unused");

  // Without a plate the set falls back to the location description.
  const noPlate = { ...assets, [anden.id]: { ...anden, refs: [] } };
  const bare = compileShotSetImage(buildContext(project([s]), noPlate, s));
  assert.equal(src(bare.trace, "asset:a_anden.description").status, "used");
  assert.match(bare.prompt, /1940s stone station platform/);
  assert.deepEqual(bare.trace.references, []);
});

test("set-cast keyframes list the set first and do not claim the shot camera, light or location plates", () => {
  const s = shot({ set: done("set", "m_set"), setApproved: true });
  const c = compileShotImage(buildContext(project([s]), ASSETS, s));
  assert.deepEqual(c.refs.map((ref) => ref.mediaId), ["m_set", "m_sheet", "m_maleta"]);
  assert.equal(c.trace.references[0].origin, "set");
  assert.equal(src(c.trace, "shot:s1.set").status, "used");
  assert.equal(src(c.trace, "shot:s1.setApproved").status, "used");
  assert.equal(src(c.trace, "shot:s1.camera").status, "unused");
  assert.equal(src(c.trace, "shot:s1.lens").status, "unused");
  assert.equal(src(c.trace, "shot:s1.view").status, "unused");
  assert.equal(src(c.trace, "asset:a_anden.refs").status, "unused");
  assert.equal(src(c.trace, "bible.rules[0]").status, "used");
  assert.equal(src(c.trace, "bible.light").status, "unused");
  assert.equal(src(c.trace, "bible.geography").status, "unused");
  assert.match(c.prompt, /^Edit the first attached image\. It is the set of this shot/);
  assertReferences(c);

  // A set pending review is not attached; the set-review warning is traced as advisory.
  const pending = shot({ set: done("set", "m_set"), setApproved: false });
  const pc = compileShotImage(buildContext(project([pending]), ASSETS, pending));
  assert.equal(pc.refs[0].mediaId, "m_sheet");
  assert.equal(src(pc.trace, "shot:s1.set").status, "unused");
  const review = src(pc.trace, "shot:s1.setApproved");
  assert.equal(review.status, "advisory");
  assert.ok(review.affects?.includes("issues"));
  assert.ok(pc.trace.issues.some((issue) => issue.rule === "set-review"));
});

test("references trace the exact order: images, start frame, dialogue audio, voice video", () => {
  const talk = shot({ dialogue: [{ assetId: "a_elena", line: "Ya no hace falta.", delivery: "quietly", audioMediaId: "m_line" }] });
  const voiced = { ...elena, voice: { provider: "upload", design: "Female, young adult.", sample: "", videoMediaId: "m_vv", sheetVideoMediaId: "m_vs" } };
  const voicedAssets = { ...assets, [elena.id]: voiced };

  const c = compileShotVideo(buildContext(project([talk]), voicedAssets, talk), "bytedance/seedance-2-6");
  assertEqualTags(c, ["@image1", "@image2", "start-frame", "@audio1", "@video1"]);
  assertReferences(c);
  assert.deepEqual(c.trace.references.map((ref) => ref.kind), ["image", "image", "start-frame", "audio", "video"]);
  const [, , start, audio, voice] = c.trace.references;
  assert.equal(start.mediaId, "m_kf");
  assert.equal(start.origin, "keyframe");
  assert.equal(audio.mediaId, "m_line");
  assert.equal(audio.assetId, elena.id);
  assert.equal(audio.origin, "dialogue");
  assert.match(audio.scope, /dialogue line 1/);
  assert.equal(voice.mediaId, "m_vs");
  assert.equal(voice.assetId, elena.id);
  assert.equal(voice.origin, "voice-sheet");
  assert.match(voice.scope, /speaking reference/);
  assert.equal(voice.label, "the woman in the garnet coat");

  // Dialogue/voice provenance: the audio and the sheet video are used; the black voice video and the written design are shadowed.
  assert.equal(src(c.trace, "dialogue[0].line").status, "used");
  assert.equal(src(c.trace, "dialogue[0].delivery").status, "used");
  assert.equal(src(c.trace, "dialogue[0].audioMediaId").status, "used");
  assert.ok(src(c.trace, "dialogue[0].audioMediaId").affects?.includes("audio"));
  assert.equal(src(c.trace, "asset:a_elena.voice.sheetVideoMediaId").status, "used");
  assert.equal(src(c.trace, "asset:a_elena.voice.videoMediaId").status, "unused");
  assert.match(src(c.trace, "asset:a_elena.voice.videoMediaId").note ?? "", /takes precedence/);
  assert.equal(src(c.trace, "asset:a_elena.voice.design").status, "unused");
  assert.equal(src(c.trace, "project.settings.voiceSheets").status, "used");
  assert.match(c.prompt, /\(@audio1\)/);
  assert.match(c.prompt, /@video1 is a video character reference of @image1/);

  // voiceSheets off: @audio1 stays, no @videoN is attached or claimed.
  const off = project([talk]);
  off.settings = { ...off.settings, voiceSheets: false };
  const noVoice = compileShotVideo(buildContext(off, voicedAssets, talk), "bytedance/seedance-2-6");
  assertEqualTags(noVoice, ["@image1", "@image2", "start-frame", "@audio1"]);
  assertReferences(noVoice);
  assert.deepEqual(noVoice.refVideos, []);
  assert.equal(src(noVoice.trace, "asset:a_elena.voice.sheetVideoMediaId").status, "unused");
  assert.equal(src(noVoice.trace, "project.settings.voiceSheets").status, "used");
  assert.ok(!noVoice.prompt.includes("@video"));

  // A model without audio refs still receives the voice video; the audio media id is traced as unused.
  const kling = compileShotVideo(buildContext(project([talk]), voicedAssets, talk), "kling/kling-4");
  assertEqualTags(kling, ["@image1", "@image2", "start-frame", "@video1"]);
  assertReferences(kling);
  assert.equal(src(kling.trace, "dialogue[0].audioMediaId").status, "unused");
  assert.match(src(kling.trace, "dialogue[0].audioMediaId").note ?? "", /accepts no audio references/);
  assert.equal(src(kling.trace, "asset:a_elena.voice.sheetVideoMediaId").status, "used");
});

function assertEqualTags(c: Compiled, tags: string[]): void {
  assert.deepEqual(c.trace.references.map((ref) => ref.tag), tags);
}

test("a still never claims speech: dialogue is advisory/unused and no audio or voice is attached", () => {
  const talk = shot({ dialogue: [{ assetId: "a_elena", line: "Ya no hace falta.", delivery: "quietly", audioMediaId: "m_line" }] });
  const c = compileShotImage(buildContext(project([talk]), ASSETS, talk));
  assert.ok(c.trace.references.every((ref) => ref.kind === "image"));
  assert.deepEqual(c.refAudios, []);
  assert.deepEqual(c.refVideos, []);
  assert.equal(src(c.trace, "dialogue[0].assetId").status, "advisory");
  assert.ok(src(c.trace, "dialogue[0].assetId").affects?.includes("issues"));
  assert.equal(src(c.trace, "dialogue[0].line").status, "unused");
  assert.equal(src(c.trace, "dialogue[0].delivery").status, "unused");
  assert.equal(src(c.trace, "dialogue[0].audioMediaId").status, "unused");
  assert.ok(c.trace.issues.some((issue) => issue.rule === "dialogue-in-still"));
});

test("repair traces target/change/protect, keeps the edited frame first, and marks shadowed shot fields", () => {
  const base = shot({ id: "s0" });
  const edit = shot({ id: "s2", editOf: "s0", notes: "She lifts the suitcase handle" });
  const c = compileShotRepair(
    buildContext(project([base, edit]), ASSETS, edit),
    { generationId: "g1", target: "the woman standing still", change: "she lifts the suitcase handle", protect: "everyone else" },
    "google/nano-banana-pro",
  );
  const t = c.trace;
  assert.equal(t.target, "repair");
  assert.equal(t.skill, "scenecraft");
  assert.equal(t.kind, "image");
  assert.equal(t.promptHash, "fnv1a64:815c1ea42ee73cda");
  assert.deepEqual(c.refs.map((ref) => ref.mediaId), ["m_kf", "m_sheet", "m_plate", "m_maleta"]);
  assert.equal(t.references[0].role, "edit-base");
  assert.equal(t.references[0].origin, "edit-base");
  assert.equal(t.references[0].mediaId, "m_kf");
  assertReferences(c);
  assert.equal(src(t, "repair.generationId").status, "used");
  assert.equal(src(t, "repair.target").status, "used");
  assert.equal(src(t, "repair.change").status, "used");
  assert.equal(src(t, "repair.protect").status, "used");
  assert.equal(src(t, "shot:s2.action").status, "unused");
  assert.equal(src(t, "shot:s2.notes").status, "unused");
  assert.equal(src(t, "shot:s2.camera").status, "unused");
  assert.equal(src(t, "shot:s2.description").status, "unused");
  assert.equal(src(t, "bible.rules[0]").status, "unused");
  assert.equal(src(t, "bible.geography").status, "unused");
  assert.match(c.prompt, /TARGET: the frame of a medium shot, waist up — the woman standing still/);
  assert.match(c.prompt, /KEEP UNCHANGED: everyone else/);
});

test("mentions trace used handles, added assets, attached extra references and unresolved warnings", () => {
  const pistola: Resource = { id: "r1", slug: "pistola", name: "Pistola", mediaId: "m_gun", type: "image", note: "a black 1940s revolver with a worn wooden grip", createdAt: "" };
  const base = shot({ id: "s0", slug: "llegada" });
  const s = shot({
    id: "s2",
    slug: "despedida",
    keyframe: undefined,
    notes: "Same bench as @llegada. She hides @pistola in her coat.",
    action: "@elena waits next to @maleta. @fantasma watches.",
  });
  const p = { ...project([base, s]), resources: [pistola] };
  const c = compileShotImage(buildContext(p, ASSETS, s));
  const t = c.trace;

  assert.equal(src(t, "mention:elena").status, "used");
  assert.match(String(src(t, "mention:elena").value), /@elena → the woman in the garnet coat/);
  assert.equal(src(t, "mention:maleta").status, "used");
  assert.equal(src(t, "mention:llegada").status, "used");
  assert.ok(src(t, "mention:llegada").affects?.includes("references"));
  assert.equal(src(t, "mention:pistola").status, "used");
  assert.ok(src(t, "mention:pistola").affects?.includes("references"));
  const ghost = src(t, "mention:fantasma");
  assert.equal(ghost.status, "used");
  assert.ok(ghost.affects?.includes("issues"));
  assert.match(ghost.note ?? "", /unknown-mention/);
  assert.ok(t.issues.some((issue) => issue.rule === "unknown-mention"));

  // @elena and @maleta added assets to the shot; @llegada and @pistola attached extra references in order.
  assert.deepEqual(c.refs.map((ref) => ref.mediaId), ["m_sheet", "m_plate", "m_maleta", "m_kf", "m_gun"]);
  assertReferences(c);
  const extras = t.references.filter((ref) => ref.origin === "mention");
  assert.deepEqual(extras.map((ref) => [ref.tag, ref.mediaId, ref.role, ref.label]), [
    ["@image4", "m_kf", "extra", "@llegada"],
    ["@image5", "m_gun", "extra", "@pistola"],
  ]);
  assert.ok(src(t, "asset:a_elena.refs").note?.includes("@image1"));
  assert.ok(src(t, "asset:a_maleta.refs").note?.includes("@image3"));

  // The set compiler neither reads those text fields nor attaches extra refs; its mentions are unused.
  const set = compileShotSetImage(buildContext(p, ASSETS, s));
  assert.equal(src(set.trace, "mention:elena").status, "unused");
  assert.equal(src(set.trace, "mention:llegada").status, "unused");
  assert.equal(src(set.trace, "mention:pistola").status, "unused");
  assert.ok(set.trace.references.every((ref) => ref.origin !== "mention"));
});

test("variants and continuity: selected beat, appearance variant and effective states are traced; unread beats are unused", () => {
  const variant: VisualVariant = { id: "wet", assetId: elena.id, name: "Mojada", change: "A rain-soaked dark wool jacket.", role: "outfit", approved: true, mediaId: "wet-image" };
  const event: StateEvent = { entityId: elena.id, field: "appearance", beat: "before", next: variant.id, evidence: "She walks through the rain." };
  const a = shot({ id: "a" });
  const b = shot({ id: "b", stateEvents: [event] });
  const vp = { ...project([a, b]), visualVariants: [variant] };
  const vc = compileShotImage(buildContext(vp, assets, b));
  const vt = vc.trace;
  assert.equal(src(vt, "asset:a_elena.variant").status, "used");
  assert.match(String(src(vt, "asset:a_elena.variant").value), /wet — Mojada/);
  assert.equal(src(vt, "continuity:a_elena.before.appearance").status, "used");
  assert.equal(src(vt, "project.visualVariants").status, "used");
  assert.equal(src(vt, "asset:a_elena.description").status, "unused");
  assert.match(String(src(vt, "asset:a_elena.description").value), /rain-soaked/);
  assert.ok(src(vt, "asset:a_elena.locks").value && JSON.stringify(src(vt, "asset:a_elena.locks").value).includes("rain-soaked"));
  assert.ok(src(vt, "asset:a_elena.description").note?.includes("variant"));
  assert.deepEqual(vc.refs.map((ref) => ref.mediaId), ["m_sheet", "wet-image", "m_plate", "m_maleta"]);
  assertReferences(vc);
  assert.equal(vt.references.find((ref) => ref.mediaId === "wet-image")?.assetId, elena.id);
  // The appearance is a before-state event: later beats are recorded as unused, not claimed.
  assert.equal(src(vt, "continuity:a_elena.during.appearance").status, "unused");
  assert.equal(src(vt, "continuity:a_elena.after.appearance").status, "unused");

  // Holder transfer: the still uses the stillBeat state, videos use before + after (end state).
  const transfer: StateEvent = { entityId: maleta.id, beat: "during", field: "holder", expected: elena.id, next: tomas.id, evidence: "Le pasa la maleta." };
  const opening = shot({ id: "opening", stateEvents: [{ ...transfer, beat: "before", expected: undefined, next: elena.id }] });
  const handover = shot({ id: "handover", stateEvents: [transfer], stillBeat: "during", propStates: {} });
  const cp = project([opening, handover]);

  const still = compileShotImage(buildContext(cp, assets, handover));
  assert.equal(src(still.trace, "continuity:a_maleta.during.holder").status, "used");
  assert.equal(src(still.trace, "continuity:a_maleta.before.holder").status, "unused");
  assert.equal(src(still.trace, "continuity:a_maleta.after.holder").status, "unused");
  assert.equal(src(still.trace, "shot:handover.stillBeat").status, "used");
  const stillState = src(still.trace, "shot:handover.propStates.a_maleta");
  assert.equal(stillState.status, "used");
  assert.match(stillState.note ?? "", /continuity during state merged/);
  assert.match(still.prompt, /Held by the man in the grey overcoat/);

  const video = compileShotVideo(buildContext(cp, assets, handover), "bytedance/seedance-2-5");
  assert.equal(src(video.trace, "continuity:a_maleta.before.holder").status, "used");
  assert.equal(src(video.trace, "continuity:a_maleta.after.holder").status, "used");
  assert.equal(src(video.trace, "continuity:a_maleta.during.holder").status, "unused");
  assert.equal(src(video.trace, "shot:handover.stillBeat").status, "unused");
  assert.equal(src(video.trace, "shot:handover.endStates.a_maleta").status, "used");
  assert.match(video.prompt, /Held by the woman in the garnet coat/);
  assert.match(video.prompt, /by the last frame, The brown leather suitcase: Held by the man in the grey overcoat/);
});

test("multi-shot clips trace cuts according to each compiler's reading", () => {
  const s = shot({
    assetIds: ["a_elena", "a_tomas", "a_anden"],
    action: "",
    cuts: [
      { size: "PG", camera: "Handheld, chest height.", lens: "54° (40mm)", duration: 4, action: "@elena and @tomas walk and laugh." },
      { size: "PP", camera: "Static, close on her.", duration: 3.5, action: "@elena turns her head back." },
    ],
  });
  const p = (shotToCompile = s) => project([shotToCompile]);

  const seed = compileShotVideo(buildContext(p(), ASSETS, s), "bytedance/seedance-2-5");
  assert.equal(src(seed.trace, "shot:s1.cuts[0].action").status, "used");
  assert.equal(src(seed.trace, "shot:s1.cuts[0].camera").status, "used");
  assert.equal(src(seed.trace, "shot:s1.cuts[0].size").status, "used");
  assert.equal(src(seed.trace, "shot:s1.cuts[0].duration").status, "used");
  assert.equal(src(seed.trace, "shot:s1.cuts[0].lens").status, "used");
  assert.equal(src(seed.trace, "shot:s1.cuts[1].action").status, "used");
  // cut 2 has no lens: the shot's lens is the traced fallback, not a silent read.
  assert.equal(src(seed.trace, "shot:s1.lens").status, "fallback");
  assert.match(src(seed.trace, "shot:s1.lens").note ?? "", /cut 2 has no lens/);
  assert.equal(src(seed.trace, "shot:s1.size").status, "unused");
  assert.equal(src(seed.trace, "shot:s1.camera").status, "unused");
  assert.equal(src(seed.trace, "shot:s1.duration").status, "unused");
  assert.match(seed.prompt, /2 shots\. Total 7\.5 seconds/);

  const kling = compileShotVideo(buildContext(p(), ASSETS, s), "kling/kling-4");
  assert.equal(src(kling.trace, "shot:s1.cuts[0].action").status, "used");
  assert.equal(src(kling.trace, "shot:s1.cuts[1].duration").status, "used");
  assert.equal(src(kling.trace, "shot:s1.cuts[0].camera").status, "used");
  assert.equal(src(kling.trace, "shot:s1.cuts[0].lens").status, "used");
  assert.equal(src(kling.trace, "shot:s1.cuts[0].size").status, "used");
  assert.equal(src(kling.trace, "shot:s1.camera").status, "unused");
  assert.equal(src(kling.trace, "shot:s1.lens").status, "fallback");
  assert.equal(src(kling.trace, "shot:s1.duration").status, "unused");

  const still = compileShotImage(buildContext(p(), ASSETS, s));
  assert.equal(src(still.trace, "shot:s1.cuts[0].action").status, "used");
  assert.equal(src(still.trace, "shot:s1.cuts[0].camera").status, "used");
  assert.equal(src(still.trace, "shot:s1.cuts[0].lens").status, "used");
  assert.equal(src(still.trace, "shot:s1.cuts[0].size").status, "used");
  assert.equal(src(still.trace, "shot:s1.size").status, "unused");
  assert.equal(src(still.trace, "shot:s1.camera").status, "unused");
  assert.equal(src(still.trace, "shot:s1.lens").status, "unused");
  assert.equal(src(still.trace, "shot:s1.description").status, "unused");
  assertReferences(still);
});

test("a video without a start frame attaches the plate and traces keyframe/fromKeyframe accordingly", () => {
  const s = shot({ keyframe: undefined });
  const c = compileShotVideo(ctxOf(s), "bytedance/seedance-2-5");
  assert.equal(c.startFrame, undefined);
  assert.deepEqual(c.refs.map((ref) => ref.mediaId), ["m_sheet", "m_plate", "m_maleta"]);
  assertReferences(c);
  assert.ok(c.trace.references.every((ref) => ref.kind === "image"));
  assert.equal(src(c.trace, "shot:s1.view").status, "used");
  assert.equal(src(c.trace, "shot:s1.keyframe").status, "unused");
  assert.equal(src(c.trace, "asset:a_anden.refs").status, "used");
  assert.equal(src(c.trace, "asset:a_anden.handle").status, "used");
  assert.ok(c.trace.issues.some((issue) => issue.rule === "video-needs-keyframe"));
  assert.ok(c.prompt.includes("THE PLACE — CRITICAL"));

  const ignored = shot({ keyframe: done("g1", "m_kf"), fromKeyframe: false });
  const k = compileShotVideo(ctxOf(ignored), "bytedance/seedance-2-5");
  assert.equal(k.startFrame, undefined);
  assert.equal(src(k.trace, "shot:s1.fromKeyframe").status, "used");
  assert.equal(src(k.trace, "shot:s1.keyframe").status, "unused");
  assertReferences(k);
});

test("trace is deterministic, browser-safe and independent of the presentation title", () => {
  assert.equal(hashPrompt(""), "fnv1a64:cbf29ce484222325");
  assert.equal(hashPrompt("abc"), "fnv1a64:e71fa2190541574b");
  assert.equal(hashPrompt("hello"), "fnv1a64:a430d84680aabd0b");

  const first = compileShotImage(ctxOf());
  const second = compileShotImage(ctxOf());
  assert.deepEqual(second.trace, first.trace);
  assert.equal(JSON.stringify(second.trace), JSON.stringify(first.trace));

  const v1 = compileShotVideo(ctxOf(), "bytedance/seedance-2-5");
  const v2 = compileShotVideo(ctxOf(), "bytedance/seedance-2-5");
  assert.deepEqual(v2.trace, v1.trace);

  const set1 = compileShotSetImage(ctxOf());
  const set2 = compileShotSetImage(ctxOf());
  assert.deepEqual(set2.trace, set1.trace);

  const base = compileShotImage(ctxOf(shot()));
  const renamed = compileShotImage(ctxOf(shot({ title: "Otro título" })));
  assert.equal(renamed.trace.promptHash, base.trace.promptHash, "the title is not in the prompt");
  assert.equal(renamed.prompt, base.prompt);
  const changed = compileShotImage(ctxOf(shot({ action: "She turns away from the clock." })));
  assert.notEqual(changed.trace.promptHash, base.trace.promptHash, "a different action changes the prompt hash");
  assert.equal(changed.trace.promptHash, hashPrompt(changed.prompt));

  // The manifest is plain JSON data (no class instances, functions or cycles).
  assert.deepEqual(JSON.parse(JSON.stringify(first.trace)), first.trace);
});
