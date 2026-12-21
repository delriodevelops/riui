import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { compileShotRepair, buildContext } from "@/lib/prompting";
import { ASSETS, elena, project, shot } from "./fixtures";

test("localized repair prompt names the mask rectangle and protects the rest", () => {
  const s = shot();
  const result = compileShotRepair(buildContext(project([s]), ASSETS, s), {
    generationId: s.keyframe!.id, target: "The platform", change: "Remove the extra suitcase.", protect: "Keep the cast.",
    mask: { x: 0.1, y: 0.2, width: 0.3, height: 0.25 },
  }, "google/nano-banana-pro");
  assert.match(result.prompt, /LOCALIZED MASK/);
  assert.match(result.prompt, /x 10%–40%, y 20%–45%/);
  assert.match(result.prompt, /Outside that mask every pixel/);
});

test("mask edits require a capable model and the mask media reaches the provider", async () => {
  process.env.RIUI_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "riui-mask-"));
  const { confirmShotQuote, attachUpload, quoteShot } = await import("@/lib/generation/service");
  const { mockProvider } = await import("@/lib/providers/mock");
  const { createProject, newShot, saveMedia, updateLibrary, updateProject } = await import("@/lib/store/store");
  const originalSubmit = mockProvider.submitImage;
  let receivedMask: string | undefined;
  mockProvider.submitImage = async (req) => { receivedMask = req.mask?.mediaId; return { jobId: "mock-mask", uploaded: {} }; };
  try {
    const p = await createProject({ name: "Mask" });
    const still = await saveMedia(Buffer.from("still"), "image/png");
    const mask = await saveMedia(Buffer.from("mask"), "image/png");
    await updateLibrary((lib) => { lib.assets.push({ ...elena, refs: [{ role: "sheet", mediaId: still.id }] }); });
    const s = newShot({ assetIds: [elena.id] });
    await updateProject(p.id, (current) => { current.shots.push(s); current.assetIds.push(elena.id); });
    await attachUpload(p.id, s.id, "keyframe", still.id);
    const current = (await import("@/lib/store/store")).getProject(p.id);
    const saved = (await current)!.shots[0];
    const repair = {
      generationId: saved.keyframe!.id, target: "The platform", change: "Remove the extra suitcase.",
      mask: { x: 0.1, y: 0.1, width: 0.4, height: 0.4, mediaId: mask.id },
    };
    await assert.rejects(quoteShot({ projectId: p.id, shotId: s.id, slot: "keyframe", model: "google/nano-banana-pro", repair }), /máscara/);
    const quote = await quoteShot({ projectId: p.id, shotId: s.id, slot: "keyframe", model: "mock/placeholder", repair });
    assert.equal(quote.mask?.mediaId, mask.id);
    assert.match(quote.prompt, /LOCALIZED MASK/);
    await confirmShotQuote(quote.quoteId);
    assert.equal(receivedMask, mask.id);
  } finally {
    mockProvider.submitImage = originalSubmit;
    delete process.env.RIUI_DATA_DIR;
  }
});
