import { test } from "node:test";
import assert from "node:assert/strict";
import { diffText, parseDiff, singleSideText, summarizeDiff } from "@/lib/domain/text-diff";

test("parseDiff reads the server's bounded diff prefixes", () => {
  const lines = parseDiff("  same line\n- old line\n+ new line\n- … 3 líneas quitadas más");
  assert.deepEqual(lines, [
    { kind: "ctx", text: "same line" },
    { kind: "del", text: "old line" },
    { kind: "add", text: "new line" },
    { kind: "del", text: "… 3 líneas quitadas más" },
  ]);
  assert.deepEqual(summarizeDiff(lines), { added: 1, removed: 2 });
  assert.deepEqual(parseDiff(""), []);
});

test("diffText marks only the changed line of a shared prefix and suffix", () => {
  const lines = diffText("a\nb\nc", "a\nB\nc");
  assert.deepEqual(lines, [
    { kind: "ctx", text: "… 1 línea igual al inicio" },
    { kind: "del", text: "b" },
    { kind: "add", text: "B" },
    { kind: "ctx", text: "… 1 línea igual al final" },
  ]);
  assert.deepEqual(summarizeDiff(lines), { added: 1, removed: 1 });
});

test("diffText handles added, removed and identical values", () => {
  assert.deepEqual(diffText("", "one\ntwo"), [
    { kind: "add", text: "one" },
    { kind: "add", text: "two" },
  ]);
  assert.deepEqual(diffText("one\ntwo", ""), [
    { kind: "del", text: "one" },
    { kind: "del", text: "two" },
  ]);
  assert.deepEqual(diffText("same", "same"), [{ kind: "ctx", text: "same" }]);
});

test("diffText trims a shared suffix and adds only the inserted line", () => {
  const lines = diffText("title\nbody\nend", "title\nnew\nbody\nend");
  assert.deepEqual(lines, [
    { kind: "ctx", text: "… 1 línea igual al inicio" },
    { kind: "add", text: "new" },
    { kind: "ctx", text: "… 2 líneas iguales al final" },
  ]);
});

test("diffText bounds very large values and clipped lines", () => {
  const big = Array.from({ length: 300 }, (_, i) => `line ${i}`).join("\n");
  const next = Array.from({ length: 300 }, (_, i) => `line ${i} changed`).join("\n");
  const lines = diffText(big, next, { maxLines: 12 });
  assert.ok(lines.length <= 12);
  assert.ok(lines.some((line) => line.kind === "ctx" && /más/.test(line.text)));

  const long = diffText("x".repeat(400), "y".repeat(400), { maxLine: 20 });
  assert.equal(long.find((line) => line.kind === "del")?.text, `${"x".repeat(20)}…`);
});

test("singleSideText marks every line of an added or removed value", () => {
  assert.deepEqual(singleSideText("a\nb", "add"), [
    { kind: "add", text: "a" },
    { kind: "add", text: "b" },
  ]);
  assert.deepEqual(summarizeDiff(singleSideText("a\nb", "del")), { added: 0, removed: 2 });
});
