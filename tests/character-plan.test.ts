import { test } from "node:test";
import assert from "node:assert/strict";
import { characterPlan } from "@/lib/domain/character-plan";
import { elena, project, shot, tomas } from "./fixtures";

test("character prep reuses a complete sheet or existing face and follows Castkit dependency order", () => {
  assert.equal(characterPlan(elena).next, undefined);
  const uncast = { ...tomas, refs: [] };
  assert.equal(characterPlan(uncast).next, "face");
  assert.equal(characterPlan({ ...uncast, refs: tomas.refs.filter((ref) => ref.role === "face") }).next, "outfit");
  assert.equal(characterPlan(tomas).next, "sheet");
  assert(characterPlan(tomas, project([shot({ dialogue: [{ assetId: tomas.id, line: "Hola." }] })])).needsVoice);
});
