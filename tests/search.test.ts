import assert from "node:assert/strict";
import test from "node:test";
import { normalizeSearchText } from "../src/lib/search.ts";

test("search ignores accents and accepts @mentions", () => {
  assert.equal(normalizeSearchText("  @EL ANDÉN  "), "el anden");
});
