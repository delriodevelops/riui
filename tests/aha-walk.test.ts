import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const unpack = (name: string) =>
  gunzipSync(readFileSync("public/recon360/aha-tour/" + name + ".bin.gz"));

test("station triangles use valid vertices and all ten material categories", () => {
  const mesh = unpack("station");
  const count = mesh.readUInt32LE();
  const indices = 4 + 16 * count;
  assert.ok(mesh.length > indices);
  assert.equal((mesh.length - indices) % 12, 0);
  const materials = new Set<number>();
  for (let i = 19; i < indices; i += 16) materials.add(mesh[i]);
  assert.deepEqual([...materials].sort(), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (let i = indices; i < mesh.length; i += 4) {
    if (mesh.readUInt32LE(i) >= count) assert.fail("Invalid station index at byte " + i);
  }
});

test("station visibility grid covers both sheltered and exposed surfaces", () => {
  const volume = unpack("visibility");
  assert.equal(volume.length, 112 * 56 * 672);
  assert.ok(volume.some((value) => value < 32));
  assert.ok(volume.some((value) => value > 220));
});

test("the calibrated video sweep retains a warmer north and cooler south", () => {
  const sweep = unpack("sweep");
  assert.equal(sweep.length, 1024 * 96 * 4);
  function warmth(start: number) {
    let total = 0;
    for (let y = 0; y < 96; y++) {
      for (let x = start; x < start + 48; x++) {
        const offset = (1024 * y + x) * 4;
        total += sweep[offset] - sweep[offset + 2];
      }
    }
    return total;
  }
  assert.ok(warmth(488) > warmth(0));
});
