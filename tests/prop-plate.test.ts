import { test } from "node:test";
import assert from "node:assert/strict";
import { compilePropPlate } from "@/lib/prompting";
import { carries, compileAssetRef } from "@/lib/prompting/assets";
import type { Asset } from "@/lib/domain/types";
import { anden, project } from "./fixtures.ts";

const base = { tags: [], createdAt: anden.createdAt, updatedAt: anden.updatedAt };

const train: Asset = {
  ...base,
  id: "p_train",
  kind: "prop",
  name: "El tren",
  slug: "tren",
  handle: "the steam train",
  description: "A dark steam locomotive with its carriages, stopped beside the old station platform, releasing steam.",
  locks: ["Exactly five graphite coaches coupled in one row behind the locomotive"],
  scale: "full-size main-line train: the locomotive and its five coaches together are about 110 m long",
  refs: [],
};

test("a long vehicle's reference sheet is one complete, uncropped, isolated view with exact counts", () => {
  const prompt = compilePropPlate(train);
  const objectLine = prompt.split("\n").find((line) => line.startsWith("The object:")) ?? "";
  assert.doesNotMatch(objectLine, /station|platform|beside/i, "the place is removed from the object description");
  assert.match(objectLine, /A dark steam locomotive with its carriages, releasing steam\./);
  assert.match(prompt, /shown ONCE in a single complete side view/);
  assert.doesNotMatch(prompt, /shown twice side by side/);
  assert.match(prompt, /Never cropped, never cut by a frame edge, never split into two views/);
  assert.match(prompt, /no station, no platform, no track, no building/);
  assert.match(prompt, /Exactly five graphite coaches/);
  assert.match(prompt, /110 m long/);
});

test("ordinary props keep two views, lose their placement and are isolated on grey", () => {
  const suitcase: Asset = {
    ...base,
    id: "p_suitcase",
    kind: "prop",
    name: "La maleta",
    slug: "maleta",
    handle: "the brown leather suitcase",
    description: "A worn brown leather suitcase with buckles, at the feet of the woman in the garnet coat.",
    locks: [],
    refs: [],
  };
  const suitcasePrompt = compilePropPlate(suitcase);
  assert.match(suitcasePrompt, /shown twice side by side/);
  assert.match(suitcasePrompt, /The object: A worn brown leather suitcase with buckles\./);
  assert.doesNotMatch(suitcasePrompt, /at the feet of|woman/i);
  assert.match(suitcasePrompt, /complete and isolated/);

  const clock: Asset = {
    ...base,
    id: "p_clock",
    kind: "prop",
    name: "El reloj",
    slug: "reloj",
    handle: "the station clock",
    description: "A large round station clock hanging from the ceiling of the old station platform (no legible numbers).",
    locks: [],
    refs: [],
  };
  const clockPrompt = compilePropPlate(clock);
  assert.match(clockPrompt, /The object: A large round station clock \(no legible numbers\)\./);
  assert.doesNotMatch(clockPrompt, /hanging from the ceiling/i);
});

test("a character who only mentions the train does not carry it into the train's reference sheet", () => {
  const tomasMention: Asset = {
    ...base,
    id: "c_tomas",
    kind: "character",
    name: "Tomás",
    slug: "tomas",
    handle: "the man in the grey coat",
    description: "A man of about 35. He is the one leaving on the steam train.",
    locks: [],
    refs: [{ role: "outfit", mediaId: "m_outfit" }, { role: "sheet", mediaId: "m_sheet" }],
  };
  assert.equal(carries(tomasMention, train), false);
  const compiled = compileAssetRef(train, "object", project().bible, undefined, undefined, [tomasMention]);
  assert.deepEqual(compiled.refs, []);
  assert.doesNotMatch(compiled.prompt, /as the person carries it|attached image/i);
  assert.match(compiled.prompt, /single complete side view/);
});
