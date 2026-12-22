import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("the shot package bundles the prompt, direction, references and motion video", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "riui-package-"));
  process.env.RIUI_DATA_DIR = tmp;
  try {
    const store = await import("@/lib/store/store");
    const { buildShotPackage } = await import("@/lib/generation/package");
    const project = await store.createProject({ name: "Paquete" });
    const location = store.newAsset({ kind: "location", name: "Andén", slug: "anden-paquete", handle: "the old station platform", description: "A platform.", refs: [] });
    const character = store.newAsset({ kind: "character", name: "Elena", slug: "elena-paquete", handle: "the woman in the garnet coat", description: "A woman.", refs: [] });
    const plate = await store.saveMedia(Buffer.from("fake-png"), "image/png", { originalName: "plate.png" });
    const motion = await store.saveMedia(Buffer.from("fake-mp4"), "video/mp4", { originalName: "motion.mp4" });
    location.refs.push({ role: "plate", mediaId: plate.id });
    character.refs.push({ role: "sheet", mediaId: plate.id });
    await store.updateLibrary((library) => void library.assets.push(location, character));
    await store.updateProject(project.id, (p) => {
      p.assetIds.push(location.id, character.id);
      p.shots.push(store.newShot({ title: "Toma", duration: 5, assetIds: [location.id, character.id] }));
      p.resources.push({
        id: store.newId("res"), slug: "motion", name: "Movimiento 3D", mediaId: motion.id, type: "video", note: "", createdAt: store.now(),
        spatialMotionReference: {
          shotId: "", locationId: location.id, kind: "rgb", format: "mp4", durationS: 5, fps: 24, width: 1280, height: 720,
          sceneHash: "s", cameraHash: "c", blockingHash: "b", aspect: "16:9", provenance: "estimated", providerId: "directed-3d",
        },
      });
    });
    const saved = (await store.getProject(project.id))!;
    const shot = saved.shots[0];
    await store.updateProject(project.id, (p) => void (p.resources[0].spatialMotionReference!.shotId = p.shots[0].id));

    const pkg = await buildShotPackage(project.id, shot.id, { note: "desde el estudio" });
    assert.equal(pkg.bytes.subarray(0, 2).toString(), "PK");
    assert.match(pkg.filename, /-seedance\.zip$/);
    assert.ok(pkg.files.includes("prompt.txt"));
    assert.ok(pkg.files.includes("direccion.json"));
    assert.ok(pkg.files.includes("README.txt"));
    assert.ok(pkg.files.includes("referencia-color.mp4"));
    assert.ok(pkg.files.some((file) => file.startsWith("referencias/imagen-")), "attached image references travel with the prompt");
  } finally {
    delete process.env.RIUI_DATA_DIR;
    await rm(tmp, { recursive: true, force: true });
  }
});
