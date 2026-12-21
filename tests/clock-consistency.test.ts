import { test } from "node:test";
import assert from "node:assert/strict";
import { buildContext, compilePropPlate, compileShotImage, compileShotSetImage, compileShotVideo } from "@/lib/prompting";
import { compileAssetRef } from "@/lib/prompting/assets";
import { clockPromptLine, clockTimeFromLock, clockTimeOf, DEFAULT_CLOCK_TIME, isClockAsset } from "@/lib/domain/clocks";
import type { Asset } from "@/lib/domain/types";
import { anden, ASSETS, elena, maleta, project, shot } from "./fixtures.ts";

const base = { tags: [], createdAt: anden.createdAt, updatedAt: anden.updatedAt };
const reloj: Asset = {
  ...base,
  id: "a_reloj",
  kind: "prop",
  name: "El reloj",
  slug: "reloj",
  handle: "the station clock",
  description: "A large round station clock with two black hands and no numerals.",
  locks: [],
  refs: [],
};

test("clock props are detected and resolve one fixed time from field, lock or default", () => {
  assert.equal(isClockAsset(reloj), true);
  assert.equal(isClockAsset(maleta), false);
  assert.equal(isClockAsset(elena), false);
  assert.equal(clockTimeOf(reloj), DEFAULT_CLOCK_TIME);
  assert.equal(clockTimeFromLock("The hands stay at five minutes to seven"), "five minutes to seven");
  assert.equal(clockTimeFromLock("Las agujas marcan las siete menos cinco"), "las siete menos cinco");
  assert.equal(clockTimeFromLock("Both clock faces agree"), null);
  assert.equal(clockTimeOf({ ...reloj, locks: ["The hands stay at five minutes to seven"] }), "five minutes to seven");
  assert.equal(clockTimeOf({ ...reloj, clockTime: "6:55", locks: ["The hands stay at five minutes to seven"] }), "6:55");
  assert.equal(clockTimeOf({ ...reloj, clockTime: "at 6:55" }), "6:55");
  assert.match(clockPromptLine({ ...reloj, clockTime: "6:55" }) ?? "", /exact time 6:55/);
});

test("every image and video prompt with the clock carries its fixed time", () => {
  const assets = [...ASSETS, reloj];
  const s = shot({ assetIds: ["a_elena", "a_anden", "a_reloj"], action: "She stands still under the station clock." });
  const p = project([s]);
  p.assetIds.push(reloj.id);
  const ctx = buildContext(p, assets, s);
  const expected = /THE CLOCK — CRITICAL: every face of the station clock shows the exact time five minutes to seven/;

  assert.match(compileShotImage(ctx).prompt, expected);
  assert.match(compilePropPlate(reloj), expected);
  for (const model of ["bytedance/seedance-2-5", "alibaba/happywan", "sand-ai/magi-2", "kling/kling-4"]) {
    assert.match(compileShotVideo(ctx, model).prompt, expected, model);
  }

  const custom = { ...reloj, clockTime: "6:55" };
  const customAssets = [...ASSETS, custom];
  const customCtx = buildContext(p, customAssets, s);
  assert.match(compileShotImage(customCtx).prompt, /exact time 6:55/);
  assert.doesNotMatch(compileShotImage(customCtx).prompt, /five minutes to seven/);
});

test("clocks are not injected into shots where no clock appears or is mentioned", () => {
  const assets = [...ASSETS, reloj];
  const s = shot({ assetIds: ["a_elena", "a_anden"], action: "She waits by the edge.", description: "She waits." });
  const p = project([s]);
  p.bible.geography = "The suitcase rests 3 m from the edge.";
  const prompt = compileShotImage(buildContext(p, assets, s)).prompt;
  assert.doesNotMatch(prompt, /THE CLOCK — CRITICAL/);
});

test("empty sets and location plates lock the clock time when the place itself has a clock", () => {
  const assets = [...ASSETS, reloj];
  const s = shot({ assetIds: ["a_elena", "a_anden"], action: "She waits." });
  // Fixture geography names the clock; the project has a clock asset: the set inherits its fixed time.
  const p = project([s]);
  p.assetIds.push(reloj.id);
  const set = compileShotSetImage(buildContext(p, assets, s));
  assert.match(set.prompt, /THE CLOCK — CRITICAL: every face of the station clock shows the exact time five minutes to seven/);

  const clockLocation = { ...anden, description: "A 1940s stone station platform with an iron canopy and a round hanging station clock." };
  const plate = compileAssetRef(clockLocation, "plate", project().bible, undefined, undefined, [reloj]);
  assert.match(plate.prompt, /THE CLOCK — CRITICAL: every face of the station clock shows the exact time five minutes to seven/);

  const noClock = { ...anden, description: "A 1940s stone station platform with an iron canopy." };
  const bible = { ...project().bible, geography: "The track runs 2 m from the edge.", light: "Cold dawn." };
  const plain = compileAssetRef(noClock, "plate", bible, undefined, undefined, [reloj]);
  assert.doesNotMatch(plain.prompt, /THE CLOCK — CRITICAL/);
});
