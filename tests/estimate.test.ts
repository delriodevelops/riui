import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateProject, planBudget, type Balance } from "@/lib/generation/estimate";
import { ASSETS, project as makeProject, shot as makeShot } from "./fixtures.ts";

const assets = Object.fromEntries(ASSETS.map((a) => [a.id, a]));
const priced = (p = makeProject()) => ({ ...p, settings: { ...p.settings, imageModel: "google/nano-banana-3", videoModel: "bytedance/seedance-2-5" } });

test("the estimate counts only what is missing, in production order, with catalogue prices", () => {
  const p = priced();
  const e = estimateProject(p, assets);
  // Tomás has face and outfit → only his sheet; Elena, the platform and the suitcase are complete.
  assert.deepEqual(e.units.filter((u) => u.group === "refs").map((u) => u.label), ["Tomás: hoja"]);
  // The shot has its keyframe, not its video.
  assert.equal(e.units.filter((u) => u.group === "keyframes").length, 0);
  const v = e.units.find((u) => u.group === "videos")!;
  assert.equal(v.seconds, 5);
  assert.equal(v.usd, 0.514);
  assert.equal(e.totals.usd, 0.5476);
  assert.equal(e.totals.unpriced, 0);
  assert.deepEqual(e.units.map((u) => u.group), ["refs", "videos"]);
});

test("a place seen in three shots gets a sweep; lines without audio count as voice credits", () => {
  const shots = [
    makeShot({ id: "s1", dialogue: [{ assetId: "a_elena", line: "Ya llega." }] }),
    makeShot({ id: "s2" }),
    makeShot({ id: "s3" }),
  ];
  const e = estimateProject(priced(makeProject(shots)), assets, { voiceProvider: "elevenlabs" });
  assert.equal(e.units.filter((u) => u.group === "sweep").length, 1);
  const voices = e.units.filter((u) => u.group === "voices");
  assert.deepEqual(voices.map((u) => u.label), ["Elena: voz de referencia", "Plano 01: frase de Elena"]);
  assert.equal(voices[1].credits, "Ya llega.".length);
  assert.ok(e.totals.credits > 0);
});

test("the plan says what the balance covers in order and what is left out", () => {
  const p = priced();
  const e = estimateProject(p, assets);
  const short: Balance[] = [{ provider: "krea", label: "Krea", unit: "usd", remaining: 0.3, source: "manual" }];
  const [plan] = planBudget(e, short, p);
  assert.equal(plan.fits, false);
  assert.equal(plan.covers, "1 referencia");
  assert.match(plan.missing, /vídeo de el plano 01/);
  assert.ok(plan.suggestions.some((s) => /planos clave/.test(s)));

  const [enough] = planBudget(e, [{ ...short[0], remaining: 10 }], p);
  assert.equal(enough.fits, true);
  assert.equal(enough.missing, "");

  const [unknown] = planBudget(e, [], p);
  assert.equal(unknown.fits, null);
  assert.ok(unknown.suggestions.some((s) => /Ajustes/.test(s)));
});

test("a model without a published price is flagged, with a priced alternative", () => {
  const p = makeProject([makeShot({ keyframe: undefined })]);
  const e = estimateProject({ ...p, settings: { ...p.settings, imageModel: "openai/gpt-image-2.5-sunburst" } }, assets);
  assert.ok(e.totals.unpriced >= 2, "sheet and keyframe have no price");
  const [plan] = planBudget(e, [], { ...p, settings: { ...p.settings, imageModel: "openai/gpt-image-2.5-sunburst" } });
  assert.ok(plan.suggestions.some((s) => /Nano Banana 3/.test(s)), JSON.stringify(plan.suggestions));
});

test("a shot animated without its keyframe does not count a keyframe", () => {
  const p = priced(makeProject([makeShot({ keyframe: undefined, approved: false }), makeShot({ id: "s2", keyframe: undefined, fromKeyframe: false })]));
  assert.equal(estimateProject(p, assets).units.filter((u) => u.group === "keyframes").length, 1);
});
