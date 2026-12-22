import { decodeStation } from "../public/recon360/aha-mesh.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const unpack = (name: string) =>
  gunzipSync(readFileSync("public/recon360/aha-tour/" + name + ".bin.gz"));

test("station triangles use valid vertices and all ten material categories", () => {
  const { count, vertices, indices } = decodeStation(unpack("station"));
  assert.ok(indices.length / 3 > 1000000);
  const materials = new Set<number>();
  for (let i = 3; i < vertices.length; i += 4) materials.add(vertices[i] >>> 24);
  assert.deepEqual([...materials].sort(), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (const index of indices) if (index >= count) assert.fail("Invalid station index");
  const normals = new Int8Array(unpack("normals"));
  assert.equal(normals.length, count * 3);
  let smooth = 0;
  for (let i = 0; i < normals.length; i += 3) {
    const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (length === 0) continue;
    if (Math.abs(length - 127) > 1) assert.fail("Invalid surface normal");
    smooth++;
  }
  assert.ok(smooth > count * 0.5);
});

test("station lightmaps and filtered HDR captures match the shader layout", () => {
  for (const name of ["day", "gas"]) {
    const map = unpack(name);
    assert.equal(map.length, 512 * 1024 * 3);
    assert.ok(map.some((value) => value > 90));
  }
  for (let i = 0; i < 8; i++) {
    const probe = unpack("probe-" + i);
    let bytes = 0;
    for (let level = 0; level < 10; level++) bytes += (512 >> level) * Math.max(1, 256 >> level) * 3;
    assert.equal(probe.length, bytes);
    assert.ok(
      probe.some((value) => value > 91),
      "Probe should preserve highlights above display white",
    );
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
