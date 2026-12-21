import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { elena } from "./fixtures";

test("shot quotes bind reference IDs and are single-use, with approved media surviving a new candidate", async () => {
  process.env.RIUI_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "riui-quote-"));
  const { confirmShotQuote, attachUpload, pollGeneration, quoteShot } = await import("@/lib/generation/service");
  const { mockProvider } = await import("@/lib/providers/mock");
  const { createProject, getProject, newShot, saveMedia, updateLibrary, updateProject } = await import("@/lib/store/store");
  const originalSubmit = mockProvider.submitImage;
  const originalPoll = mockProvider.poll;
  let submits = 0;
  let polls = 0;
  mockProvider.submitImage = async () => { submits++; return { jobId: "mock-quote", uploaded: {} }; };
  mockProvider.poll = async () => { polls++; return { status: "done", bytes: Buffer.from("sample"), mime: "image/png" }; };
  try {
    const p = await createProject({ name: "Quote test" });
    const first = await saveMedia(Buffer.from("first"), "image/png");
    const second = await saveMedia(Buffer.from("second"), "image/png");
    const s = newShot({ assetIds: [elena.id] });
    await updateLibrary((lib) => { lib.assets.push({ ...elena, refs: [{ role: "sheet", mediaId: first.id }] }); });
    await updateProject(p.id, (current) => { current.shots.push(s); current.assetIds.push(elena.id); });
    await attachUpload(p.id, s.id, "keyframe", first.id);
    await updateProject(p.id, (current) => { current.shots[0].approved = true; });
    const input = { projectId: p.id, shotId: s.id, slot: "keyframe" as const, model: "mock/placeholder" };
    await assert.rejects(quoteShot({ ...input, promptOverride: "Use @image9." }), /@image9/);
    const stale = await quoteShot(input);
    await updateLibrary((lib) => { lib.assets[0].refs[0].mediaId = second.id; });
    await assert.rejects(confirmShotQuote(stale.quoteId), /cambiaron/);
    assert.equal(submits, 0);

    const quote = await quoteShot(input);
    assert.equal(quote.prompt, stale.prompt);
    assert.equal(quote.refs[0].mediaId, second.id);
    const results = await Promise.allSettled([confirmShotQuote(quote.quoteId), confirmShotQuote(quote.quoteId)]);
    assert.equal(results[0].status, "fulfilled");
    assert.equal(results[1].status, "rejected");
    assert.equal(submits, 1);
    if (results[0].status !== "fulfilled") return;
    const generation = results[0].value;
    assert.equal(generation.prompt, quote.prompt);
    assert.deepEqual(generation.refs, quote.refs.map((ref) => ref.mediaId));
    await Promise.all([pollGeneration(generation.id), pollGeneration(generation.id)]);
    assert.equal(polls, 1);
    const saved = (await getProject(p.id))!.shots[0];
    assert.equal(saved.keyframe?.mediaId, first.id);
    assert.equal(saved.approved, true);
    assert.equal(saved.keyframeCandidate?.status, "done");
    assert.equal(saved.keyframeVersions.length, 2);
  } finally {
    mockProvider.submitImage = originalSubmit;
    mockProvider.poll = originalPoll;
    delete process.env.RIUI_DATA_DIR;
  }
});
