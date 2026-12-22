import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("the studio direction route saves the new staging and drops stale tracks", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "riui-studio-route-"));
  process.env.RIUI_DATA_DIR = tmp;
  try {
    const store = await import("@/lib/store/store");
    const { directMotion } = await import("@/lib/assistant/direct-motion");
    const { saveStudioDirection } = await import("@/lib/generation/direction");
    const project = await store.createProject({ name: "Studio" });
    const location = store.newAsset({ kind: "location", name: "Andén", slug: "anden-studio", handle: "the old station platform", description: "A stone platform.", refs: [] });
    const elena = store.newAsset({ kind: "character", name: "Elena", slug: "elena-studio", handle: "the woman in the garnet coat", description: "A woman.", refs: [] });
    const tomas = store.newAsset({ kind: "character", name: "Tomás", slug: "tomas-studio", handle: "the man in the grey overcoat", description: "A man.", refs: [] });
    await store.updateLibrary((library) => void library.assets.push(location, elena, tomas));
    await store.updateProject(project.id, (p) => void p.assetIds.push(location.id, elena.id, tomas.id));

    const saved = (await store.getProject(project.id))!;
    const library = await store.getLibrary();
    const state = { project: structuredClone(saved), library: structuredClone(library) };
    directMotion(state as never, {
      title: "Toma",
      duration: 10,
      environment: "station",
      locationId: location.id,
      cameraPath: [
        { atS: 0, positionM: [2.8, 1.5, 5], targetM: [1, 1.4, -1] },
        { atS: 10, positionM: [2.9, 1.4, -8], targetM: [1, 1.2, -11] },
      ],
      tracks: [
        { assetId: elena.id, shape: "capsule", keys: [{ atS: 0, positionM: [1, 0, 0] }, { atS: 10, positionM: [1, 0, -4] }] },
        { assetId: tomas.id, shape: "capsule", keys: [{ atS: 0, positionM: [-0.5, 0.25, -12] }, { atS: 10, positionM: [0.6, 0, -8] }] },
      ],
    });
    await store.saveProject(state.project);
    const shot = state.project.shots[0];

    const payload = await saveStudioDirection(project.id, {
      shotId: shot.id,
      duration: 12,
      cameraPath: [
        { atS: 0, positionM: [2.8, 1.5, 5], targetM: [1, 1.4, -1] },
        { atS: 12, positionM: [1.2, 1.45, -9], targetM: [0.6, 1.2, -11] },
      ],
      tracks: [{ assetId: elena.id, shape: "capsule", keys: [{ atS: 0, positionM: [1, 0, 0] }, { atS: 12, positionM: [1.4, 0, -7] }] }],
      action: "She waits under the clock.",
      environment: "station",
    });
    assert.equal(payload.duration, 12);
    assert.deepEqual(payload.tracks.map((track: { assetId: string }) => track.assetId), [elena.id]);
    assert.equal(payload.cameraPath.at(-1)?.atS, 12);

    const read = (await store.getProject(project.id))!;
    const edited = read.shots[0];
    assert.equal(edited.duration, 12);
    assert.equal(edited.motion?.tracks.length, 1, "Tomás's stale track is removed");
    assert.equal(edited.motion?.tracks[0].assetId, elena.id);
    assert.equal(edited.motion?.environment, "station", "the exported reference uses the set previewed in the studio");
    assert.equal(edited.action, "She waits under the clock.");
    assert.ok(!edited.assetIds.includes(tomas.id), "the stale track leaves the shot cast");

    await assert.rejects(
      saveStudioDirection(project.id, {
        shotId: shot.id,
        tracks: [{ assetId: elena.id, keys: [{ atS: 1, positionM: [0, 0, 0] }] }],
      }),
      /cero|comenzar/i,
    );
  } finally {
    delete process.env.RIUI_DATA_DIR;
    await rm(tmp, { recursive: true, force: true });
  }
});
