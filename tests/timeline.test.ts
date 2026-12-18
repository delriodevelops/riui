import { test } from "node:test";
import assert from "node:assert/strict";
import { buildTimeline, timecode } from "@/lib/domain/timeline";
import type { Generation } from "@/lib/domain/types";
import { project, shot } from "./fixtures.ts";

const video = (mediaId: string): Generation => ({
  id: mediaId, mediaId, kind: "video", status: "done", model: "test",
  provider: "test", prompt: "", params: {}, refs: [], createdAt: "",
});

test("the cut uses source lengths, independent editorial order and trims, then appends new shots", () => {
  const a = shot({ id: "a", video: video("asset-a"), duration: 5 });
  const b = shot({ id: "b", video: video("asset-b"), duration: 8 });
  const c = shot({ id: "c", duration: 3 });
  const p = {
    ...project([a, b, c]),
    edit: { order: ["b", "deleted", "a"], trims: { a: { mediaId: "asset-a", in: 24, out: 72 } } },
  };
  const entries = buildTimeline(p, { "asset-a": 121, "asset-b": 200 });
  assert.deepEqual(entries.map((x) => [x.shot.id, x.start, x.duration]), [
    ["b", 0, 200], ["a", 200, 48], ["c", 248, 72],
  ]);
  assert.deepEqual(p.shots.map((x) => x.id), ["a", "b", "c"]);
  assert.equal(a.duration, 5);
  assert.equal(timecode(entries[2].start, true), "00:10:08");
});

test("playback and export use the whole replacement video and ignore a trim from the prior take", () => {
  const a = shot({ id: "a", video: video("replacement") });
  const p = { ...project([a]), edit: { trims: { a: { mediaId: "old", in: 24, out: 48 } } } };
  const [entry] = buildTimeline(p, { replacement: 85 });
  assert.deepEqual(entry.range, { in: 0, out: 85 });
});
