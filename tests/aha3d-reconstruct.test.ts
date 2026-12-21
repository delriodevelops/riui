import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

test("reconstructLocation imports the mock room into the scene, saves artifacts and caches the run", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "riui-aha3d-"));
  const previousData = process.env.RIUI_DATA_DIR;
  const previousUrl = process.env.RIUI_AHA3D_URL;
  process.env.RIUI_DATA_DIR = tmp;
  delete process.env.RIUI_AHA3D_URL;
  try {
    const store = await import("@/lib/store/store");
    const generation = await import("@/lib/generation/spatial");
    const project = await store.createProject({ name: "AHA-3D test" });
    const video = await store.saveMedia(Buffer.from("fake-room-video"), "video/mp4", { originalName: "room.mp4" });
    const asset = store.newAsset({ kind: "location", name: "Sala", description: "Small living room." });
    asset.slug = "sala";
    asset.refs = [{ role: "sweep", mediaId: video.id }];
    await store.updateLibrary((library) => { library.assets.push(asset); });
    await store.updateProject(project.id, (current) => { current.assetIds.push(asset.id); });

    await assert.rejects(
      () => generation.reconstructLocation(project.id, { assetId: asset.id, providerId: "aha-3d" }),
      /no está configurado/,
    );

    const result = await generation.reconstructLocation(project.id, { assetId: asset.id, providerId: "aha-3d-mock", mode: "full" });
    assert.equal(result.cached, false);
    assert.equal(result.provider, "aha-3d-mock");
    assert.equal(result.provenance, "estimated");
    assert.equal(result.mode, "full");
    assert.equal(result.scene?.geometry, 9);
    assert.equal(result.scene?.cameras, 2);
    assert.equal(result.artifacts.length, 3);
    assert.ok(result.blendMediaId);
    assert.ok(result.viewerMediaId);

    const after = await store.getProject(project.id);
    const scene = after!.spatialScenes?.find((entry) => entry.assetId === asset.id);
    assert.ok(scene);
    assert.equal(scene!.assetId, asset.id);
    assert.equal(scene!.provider?.id, "aha-3d-mock");
    assert.equal(scene!.provider?.mode, "local");
    assert.equal(scene!.reconstruction?.blendMediaId, result.blendMediaId);
    assert.ok(scene!.geometry?.some((primitive) => primitive.id === "floor"));
    assert.ok(scene!.geometry?.every((primitive) => primitive.provenance === "estimated"));
    const resource = after!.resources.find((entry) => entry.id === result.resourceId);
    assert.equal(resource?.type, "document");
    assert.equal(resource?.file, `${asset.id}-room.blend`);
    assert.equal(resource?.spatialReconstruction?.cacheKey?.length, 16);
    const blend = await store.getMedia(result.blendMediaId!);
    assert.equal(blend?.type, "document");

    const cached = await generation.reconstructLocation(project.id, { assetId: asset.id, providerId: "aha-3d-mock", mode: "full" });
    assert.equal(cached.cached, true);
    assert.equal(cached.resourceId, result.resourceId);
    assert.equal(cached.blendMediaId, result.blendMediaId);
    const afterCached = await store.getProject(project.id);
    assert.equal(afterCached!.resources.filter((entry) => entry.spatialReconstruction).length, 1);
  } finally {
    if (previousData === undefined) delete process.env.RIUI_DATA_DIR; else process.env.RIUI_DATA_DIR = previousData;
    if (previousUrl === undefined) delete process.env.RIUI_AHA3D_URL; else process.env.RIUI_AHA3D_URL = previousUrl;
    await rm(tmp, { recursive: true, force: true });
  }
});
