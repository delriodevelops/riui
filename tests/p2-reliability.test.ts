import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { KeyedLimiter } from "@/lib/providers/limits";
import { ProviderError } from "@/lib/providers/errors";
import { elena } from "./fixtures";

test("limiter caps concurrency and retries only safe failures", async () => {
  let active = 0;
  let peak = 0;
  const limiter = new KeyedLimiter({ maxConcurrent: 2, maxPerMinute: 100, retries: 1, baseDelayMs: 1 });
  await Promise.all(Array.from({ length: 6 }, () => limiter.run("krea", async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
  })));
  assert.equal(peak, 2);

  let now = 0;
  const sleeps: number[] = [];
  const clocked = new KeyedLimiter({
    maxConcurrent: 1, maxPerMinute: 2, retries: 2, baseDelayMs: 100, sleep: async (ms) => { sleeps.push(ms); now += ms; },
    now: () => now,
  });
  let calls = 0;
  const flaky = async () => { calls++; if (calls === 1) throw new ProviderError("slow down", 429, { retryAfterMs: 1000 }); return "ok"; };
  assert.equal(await clocked.run("p", flaky), "ok");
  assert.equal(calls, 2);
  assert.ok(sleeps[0] >= 1000);

  let postCalls = 0;
  const post = new KeyedLimiter({ retries: 2, sleep: async () => undefined, baseDelayMs: 1 });
  await assert.rejects(post.run("p", async () => { postCalls++; throw new ProviderError("server", 500); }, false));
  assert.equal(postCalls, 1);
  let getCalls = 0;
  await assert.rejects(post.run("p", async () => { getCalls++; throw new ProviderError("server", 500); }, true));
  assert.equal(getCalls, 3);
});

test("idempotency ledger deduplicates concurrent submits and refuses silent retries after uncertain failure", async () => {
  process.env.RIUI_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "riui-idem-"));
  const { submitIdempotent, readIdempotency } = await import("@/lib/generation/idempotency");
  const store = new Map<string, { id: string; status?: string }>();
  let creates = 0;
  const create = async (id: string) => {
    creates++;
    await new Promise((resolve) => setTimeout(resolve, 10));
    const record = { id, status: "queued" };
    store.set(id, record);
    return record;
  };
  const [a, b] = await Promise.all([
    submitIdempotent("key-1", create, async (id) => store.get(id) ?? null),
    submitIdempotent("key-1", create, async (id) => store.get(id) ?? null),
  ]);
  assert.equal(creates, 1);
  assert.equal(a.id, b.id);
  const again = await submitIdempotent("key-1", create, async (id) => store.get(id) ?? null);
  assert.equal(again.id, a.id);
  assert.equal(creates, 1);
  assert.equal((await readIdempotency("key-1"))?.state, "submitted");

  let safeCreates = 0;
  await assert.rejects(submitIdempotent("key-2", async () => { safeCreates++; throw new ProviderError("bad request", 400); }, async () => null), /bad request/);
  assert.equal((await readIdempotency("key-2")), undefined);
  await submitIdempotent("key-2", async (id) => { safeCreates++; return { id, status: "queued" }; }, async () => null);
  assert.equal(safeCreates, 2);

  let uncertainCreates = 0;
  await assert.rejects(submitIdempotent("key-3", async () => { uncertainCreates++; throw new Error("socket reset"); }, async () => null), /incierto/);
  await assert.rejects(submitIdempotent("key-3", async () => { uncertainCreates++; return { id: "x", status: "queued" }; }, async () => null), /incierto/);
  assert.equal(uncertainCreates, 1);
  assert.equal((await readIdempotency("key-3"))?.state, "uncertain");
  delete process.env.RIUI_DATA_DIR;
});

test("job leases exclude a concurrent finalizer and recover after release", async () => {
  process.env.RIUI_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "riui-lease-"));
  const { withJobLease, LeaseBusy } = await import("@/lib/generation/lease");
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const first = withJobLease("job-1", 60_000, async () => { await gate; return "first"; });
  await new Promise((resolve) => setTimeout(resolve, 20));
  await assert.rejects(withJobLease("job-1", 60_000, async () => "second"), LeaseBusy);
  release();
  assert.equal(await first, "first");
  assert.equal(await withJobLease("job-1", 60_000, async () => "second"), "second");
  delete process.env.RIUI_DATA_DIR;
});

test("repeated confirmed quote with idempotency key and reuseExisting never pays a second submit", async () => {
  process.env.RIUI_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "riui-reuse-"));
  const { confirmShotQuote, pollGeneration, attachUpload, quoteShot } = await import("@/lib/generation/service");
  const { mockProvider } = await import("@/lib/providers/mock");
  const { createProject, newShot, saveMedia, updateLibrary, updateProject } = await import("@/lib/store/store");
  const originalSubmit = mockProvider.submitImage;
  const originalPoll = mockProvider.poll;
  let submits = 0;
  mockProvider.submitImage = async () => { submits++; return { jobId: "mock-reuse", uploaded: {} }; };
  mockProvider.poll = async () => ({ status: "done", bytes: Buffer.from("image"), mime: "image/png" });
  try {
    const p = await createProject({ name: "Reuse" });
    const media = await saveMedia(Buffer.from("frame"), "image/png");
    await updateLibrary((lib) => { lib.assets.push({ ...elena, refs: [{ role: "sheet", mediaId: media.id }] }); });
    const s = newShot({ assetIds: [elena.id] });
    await updateProject(p.id, (current) => { current.shots.push(s); current.assetIds.push(elena.id); });
    await attachUpload(p.id, s.id, "keyframe", media.id);
    const input = { projectId: p.id, shotId: s.id, slot: "keyframe" as const, model: "mock/placeholder", idempotencyKey: "retry-key-0001" };
    const first = await quoteShot(input);
    const gen = await confirmShotQuote(first.quoteId);
    const retried = await confirmShotQuote(first.quoteId);
    assert.equal(retried.id, gen.id);
    assert.equal(submits, 1);
    const second = await quoteShot(input);
    const same = await confirmShotQuote(second.quoteId);
    assert.equal(same.id, gen.id);
    assert.equal(submits, 1);
    await pollGeneration(gen.id);
    const done = await pollGeneration(gen.id);
    assert.ok(done.finalizedAt);
    const third = await quoteShot({ ...input, idempotencyKey: undefined, reuseExisting: true });
    assert.equal(third.cost, 0);
    assert.equal(third.reuse?.generationId, gen.id);
    const reused = await confirmShotQuote(third.quoteId);
    assert.equal(reused.id, gen.id);
    assert.equal(submits, 1);
  } finally {
    mockProvider.submitImage = originalSubmit;
    mockProvider.poll = originalPoll;
    delete process.env.RIUI_DATA_DIR;
  }
});
