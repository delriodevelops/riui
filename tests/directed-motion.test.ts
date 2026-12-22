import { test } from "node:test";
import assert from "node:assert/strict";
import type { Library } from "@/lib/domain/types";
import { directMotion } from "@/lib/assistant/direct-motion";
import { buildContext, compileShotVideo } from "@/lib/prompting";
import { ASSETS, anden, elena, project, shot as fixtureShot, tomas } from "./fixtures";

const library = { assets: ASSETS } as Library;

test("direct_motion builds one continuous shot and edits only the tracks it is given", () => {
  const p = project([]);
  const state = { project: p, library };
  directMotion(state, {
    title: "Toma continua",
    duration: 10,
    environment: "station",
    locationId: anden.id,
    cameraPath: [
      { atS: 0, positionM: [2.8, 1.5, 5], targetM: [1, 1.4, -1], focalLengthMm: 27 },
      { atS: 10, positionM: [2.9, 1.4, -8], targetM: [1, 1.2, -11], focalLengthMm: 27 },
    ],
    tracks: [
      { assetId: elena.id, shape: "capsule", keys: [{ atS: 0, positionM: [1.09, 0, 0] }, { atS: 10, positionM: [1.09, 0, -2] }] },
      { assetId: tomas.id, shape: "capsule", keys: [{ atS: 0, positionM: [-0.54, 0.25, -12] }, { atS: 10, positionM: [0.68, 0, -8.3] }] },
    ],
  });
  const built = p.shots[0];
  assert.equal(built.motion?.environment, "station");
  assert.equal(built.motion?.tracks.length, 2);
  assert.equal(built.blocking?.camera?.path?.length, 2);

  // A later request that only moves Tomás keeps Elena's track and the camera path.
  const cameraBefore = JSON.stringify(built.blocking?.camera);
  directMotion(state, {
    shotId: built.id,
    tracks: [{ assetId: tomas.id, keys: [{ atS: 0, positionM: [-0.54, 0.25, -12] }, { atS: 10, positionM: [1.2, 0, -6] }] }],
  });
  assert.equal(built.motion?.tracks.length, 2);
  assert.deepEqual(built.motion?.tracks.find((track) => track.assetId === elena.id)?.keys.at(-1)?.positionM, [1.09, 0, -2]);
  assert.deepEqual(built.motion?.tracks.find((track) => track.assetId === tomas.id)?.keys.at(-1)?.positionM, [1.2, 0, -6]);
  assert.equal(JSON.stringify(built.blocking?.camera), cameraBefore);

  directMotion(state, { shotId: built.id, remove: [tomas.id] });
  assert.deepEqual(built.motion?.tracks.map((track) => track.assetId), [elena.id]);
});

test("direct_motion rejects impossible tracks before they reach the renderer", () => {
  const state = { project: project([]), library };
  const base = {
    duration: 8,
    environment: "station" as const,
    locationId: anden.id,
    cameraPath: [
      { atS: 0, positionM: [2.8, 1.5, 5], targetM: [1, 1.4, -1] },
      { atS: 8, positionM: [2.9, 1.4, -8], targetM: [1, 1.2, -11] },
    ],
  };
  assert.throws(() => directMotion(state, {
    ...base,
    tracks: [{ assetId: elena.id, keys: [{ atS: 1, positionM: [0, 0, 0] }, { atS: 8, positionM: [0, 0, -2] }] }],
  }), /comenzar en cero/);
  assert.throws(() => directMotion(state, {
    ...base,
    tracks: [{ assetId: elena.id, keys: [{ atS: 0, positionM: [0, 0, 0] }, { atS: 9, positionM: [0, 0, -2] }] }],
  }), /caber en el plano/);
  assert.throws(() => directMotion(state, {
    ...base,
    environment: "scene",
    tracks: [{ assetId: tomas.id, shape: "train", keys: [{ atS: 0, positionM: [0, 0, 0] }, { atS: 8, positionM: [0, 0, -4] }] }],
  }), /tren/);
});

test("capsule markers compile into explicit @image assignments in the motion prompt", () => {
  const s = fixtureShot({
    assetIds: [elena.id, tomas.id, anden.id],
    propStates: {},
    performance: { transfer: { mediaId: "m_rgb", govern: "motion", preserveIdentity: true } },
  });
  const p = project([s]);
  p.resources.push({
    id: "res_rgb", slug: "motion", name: "Movimiento 3D", mediaId: "m_rgb", type: "video", note: "", createdAt: "",
    spatialMotionReference: {
      shotId: s.id, locationId: anden.id, kind: "rgb", format: "mp4", durationS: s.duration, fps: 24, width: 1280, height: 720,
      sceneHash: "s", cameraHash: "c", blockingHash: "b", aspect: "16:9", provenance: "estimated", providerId: "directed-3d",
      markers: [{ assetId: elena.id, label: "Red capsule" }, { assetId: tomas.id, label: "Blue capsule" }],
    },
  });
  const compiled = compileShotVideo(buildContext(p, ASSETS, s), "bytedance/seedance-2-5");
  assert.deepEqual(compiled.refVideos, ["m_rgb"]);
  assert.match(compiled.prompt, /MARKERS IN @video1/);
  assert.match(compiled.prompt, /Red capsule = @image\d+ \(the woman in the garnet coat\)/);
  assert.match(compiled.prompt, /Blue capsule = @image\d+ \(the man in the grey overcoat\)/);
  assert.match(compiled.prompt, /Invent anatomically natural poses and gait independently of the markers/);
});
