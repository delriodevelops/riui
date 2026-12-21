import { test } from "node:test";
import assert from "node:assert/strict";
import { buildScene3DLayout, scene3DFeatures } from "@/lib/domain/scene-3d";
import { anden, project, shot } from "./fixtures.ts";

test("the local 3D diorama reads architecture from the description, sides from the map and keeps plate/reverse", () => {
  const station = {
    ...anden,
    description: "Coastal station platform at dawn with iron columns under a glazed iron canopy, a brick wall, wooden bench, hanging station clock and the sea beyond the railing.",
  };
  const p = project([shot()]);
  p.bible.geography = "Master view: track and rails frame-left; wall and columns frame-right. Reverse view: track and rails frame-right; wall and columns frame-left.";
  const layout = buildScene3DLayout(p, station);
  assert.equal(layout.features.canopy, true);
  assert.equal(layout.features.wall, true);
  assert.equal(layout.features.track, true);
  assert.equal(layout.features.bench, true);
  assert.equal(layout.features.clock, true);
  assert.equal(layout.features.columns, true);
  assert.equal(layout.features.sea, true);
  assert.equal(layout.trackSide, -1);
  assert.equal(layout.wallSide, 1);
  assert.equal(layout.plate, "m_plate");
  assert.equal(layout.reverse, "m_reverse");
  assert.equal(layout.height, 4.2);
});

test("saved spatial anchors and cameras are included and clamped into the diorama", () => {
  const p = project([shot()]);
  p.spatialScenes = [{
    assetId: anden.id,
    anchors: [
      { id: "clock", label: "the station clock", positionM: [0, 3.2, -4] },
      { id: "far", label: "far away", positionM: [80, 0, -99] },
    ],
    cameras: [{ id: "cam1", name: "Master", positionM: [0, 1.6, 8], targetM: [0, 1.5, 0] }],
  }];
  const layout = buildScene3DLayout(p, anden);
  assert.equal(layout.anchors.length, 2);
  assert.deepEqual(layout.anchors[0], { id: "clock", label: "the station clock", x: 0, y: 3.2, z: -4 });
  assert.ok(layout.anchors[1].x < 3, "an out-of-stage anchor is clamped to the platform width");
  assert.ok(layout.anchors[1].z > -10, "an out-of-stage anchor is clamped to the platform length");
  assert.equal(layout.cameras[0].name, "Master");
  assert.equal(layout.cameras[0].z, 8);
});

test("feature detection handles Spanish descriptions from the PDF", () => {
  const features = scene3DFeatures("El andén de una estación antigua con columnas de hierro y una marquesina; un banco de madera, un reloj colgado y el mar al fondo.");
  assert.deepEqual(features, { canopy: true, wall: false, track: true, sea: true, bench: true, clock: true, columns: true });
});

test("diorama dimensions follow the scale and map within compact display limits, and suggested anchors cover fixed features", () => {
  const p = project([shot()]);
  p.bible.geography = "The platform runs 120 m long and 6 m wide; columns every 8 m, holding a glazed iron canopy about 6 m high. Master view: track frame-left; wall and columns frame-right.";
  const station = {
    ...anden,
    description: "Old station platform with iron columns, a glazed iron canopy, brick wall, wooden bench, hanging station clock and sea beyond the railing.",
  };
  const layout = buildScene3DLayout(p, station);
  assert.equal(layout.length, 34, "long stations widen the diorama but stay capped for performance");
  assert.equal(layout.width, 6);
  assert.equal(layout.height, 6);
  assert.ok(layout.columnsEvery > 2.5 && layout.columnsEvery <= 6);
  const ids = layout.suggestedAnchors.map((anchor) => anchor.id);
  for (const id of ["platform-centre", "station-clock", "canopy", "bench", "track", "wall", "railing", "near-end", "far-end"]) assert.ok(ids.includes(id), id);
  const column = layout.suggestedAnchors.find((anchor) => anchor.id === "column")!;
  assert.equal(column.x, 2.25, "column anchor sits on the wall side of the platform");
});
