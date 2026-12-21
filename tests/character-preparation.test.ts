import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { tomas } from "./fixtures";

test("character prep uses role model and ratio defaults, accepts overrides and keeps quotes bound to the selection", async () => {
  process.env.RIUI_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "riui-prep-"));
  try {
    const { characterPreparation, quoteCharacterStep, confirmCharacterStep } = await import("@/lib/generation/character");
    const { updateLibrary } = await import("@/lib/store/store");
    const asset = { ...tomas, id: "a_prep", slug: "prep", refs: [] };
    await updateLibrary((lib) => { lib.assets.push(asset); });

    const face = await characterPreparation({ assetId: asset.id, preferred: "google/nano-banana-pro" });
    assert.equal(face.selection?.role, "face");
    assert.equal(face.selection?.model, "google/nano-banana-3");
    assert.equal(face.selection?.compiled.aspect, "3:4");

    const tall = await characterPreparation({ assetId: asset.id, preferred: "google/nano-banana-pro", aspect: "9:16" });
    assert.equal(tall.selection?.compiled.aspect, "9:16");
    await assert.rejects(characterPreparation({ assetId: asset.id, aspect: "7:5" }), /proporción/);

    await updateLibrary((lib) => {
      const target = lib.assets.find((entry) => entry.id === asset.id)!;
      target.refs = [{ role: "face", mediaId: "m_face" }];
    });
    const outfit = await characterPreparation({ assetId: asset.id, preferred: "google/nano-banana-pro" });
    assert.equal(outfit.selection?.role, "outfit");
    assert.equal(outfit.selection?.model, "bytedance/seedream-5-5");
    assert.equal(outfit.selection?.compiled.aspect, "2:3");
    assert.deepEqual(outfit.selection?.compiled.refs, ["m_face"]);

    await updateLibrary((lib) => {
      const target = lib.assets.find((entry) => entry.id === asset.id)!;
      target.refs = [{ role: "face", mediaId: "m_face" }, { role: "outfit", mediaId: "m_outfit" }];
    });
    const sheet = await characterPreparation({ assetId: asset.id, preferred: "google/nano-banana-pro" });
    assert.equal(sheet.selection?.role, "sheet");
    assert.equal(sheet.selection?.model, "google/nano-banana-3");
    assert.equal(sheet.selection?.compiled.aspect, "16:9");

    await updateLibrary((lib) => {
      const target = lib.assets.find((entry) => entry.id === asset.id)!;
      target.refs = [];
    });
    const quote = await quoteCharacterStep({ assetId: asset.id, preferred: "mock/placeholder", aspect: "3:4" });
    assert.equal(quote.model, "mock/placeholder");
    assert.equal(quote.compiled.aspect, "3:4");
    await updateLibrary((lib) => {
      const target = lib.assets.find((entry) => entry.id === asset.id)!;
      target.description = "A changed description.";
    });
    await assert.rejects(confirmCharacterStep(asset.id, quote.quoteId), /Cambiaron/);
  } finally {
    delete process.env.RIUI_DATA_DIR;
  }
});
