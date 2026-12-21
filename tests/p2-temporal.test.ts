import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { evaluateTemporal, evaluateTransition, expectedCutTimes } from "@/lib/domain/temporal";
import { shot } from "./fixtures";

const run = promisify(execFile);

test("temporal evaluator reports duration, cut drift, audio and dialogue evidence without inventing scores", () => {
  const s = shot({ cuts: [
    { size: "PM", camera: "locked", duration: 1, action: "one" },
    { size: "PP", camera: "locked", duration: 1, action: "two" },
  ] });
  assert.deepEqual(expectedCutTimes(s), [1]);
  const ok = evaluateTemporal({
    durationS: 2, expectedDurationS: 2, expectedCutsS: [1], detectedCutsS: [1.1],
    audioPresent: false, audioSilent: true, dialogueLines: 0, sampleLumas: [10, 40, 80],
  });
  assert.equal(ok.checks.cuts?.status, "pass");
  assert.equal(ok.checks.duration?.status, "pass");
  assert.equal(ok.checks.motion?.status, "pass");
  assert.equal(ok.cutDriftS[0], 0.1);
  const bad = evaluateTemporal({
    durationS: 1, expectedDurationS: 2.5, expectedCutsS: [1], detectedCutsS: [],
    audioPresent: true, audioSilent: true, meanVolumeDb: null, dialogueLines: 2, sampleLumas: [10, 10, 10],
  });
  assert.equal(bad.checks.duration?.status, "fail");
  assert.equal(bad.checks.cuts?.status, "fail");
  assert.equal(bad.checks.dialogue?.status, "fail");
  assert.equal(bad.checks.audio?.status, "fail");
  assert.equal(bad.checks.motion?.status, "unknown");
});

test("transition check warns about large luminance and colour jumps", () => {
  const quiet = evaluateTransition({ luma: 100, r: 100, g: 100, b: 100 }, { luma: 110, r: 112, g: 108, b: 110 });
  assert.equal(quiet.issues.length, 1);
  const jump = evaluateTransition({ luma: 30, r: 20, g: 20, b: 20 }, { luma: 190, r: 200, g: 180, b: 170 });
  assert.equal(jump.issues.length, 2);
  assert.ok(jump.lumaDiff > 100);
});

test("local ffmpeg audit measures a generated clip, detects a real scene cut and stores sample evidence", async () => {
  process.env.RIUI_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), "riui-temporal-"));
  const { createProject, getProject, newShot, saveMedia, updateProject } = await import("@/lib/store/store");
  const { runTemporalAudit } = await import("@/lib/generation/temporal-qc");
  const dir = await mkdtemp(path.join(os.tmpdir(), "riui-clip-"));
  const file = path.join(dir, "cut.mp4");
  await run("ffmpeg", [
    "-v", "error", "-y",
    "-f", "lavfi", "-i", "color=c=red:s=160x90:d=1",
    "-f", "lavfi", "-i", "color=c=blue:s=160x90:d=1",
    "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0[v]",
    "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "12", file,
  ]);
  const media = await saveMedia(await import("node:fs/promises").then((fs) => fs.readFile(file)), "video/mp4");
  const p = await createProject({ name: "Temporal" });
  const s = newShot({
    duration: 2,
    cuts: [
      { size: "PM", camera: "locked", duration: 1, action: "red" },
      { size: "PP", camera: "locked", duration: 1, action: "blue" },
    ],
    video: { id: "gen_t", kind: "video", provider: "mock", model: "m", prompt: "", refs: [], params: {}, status: "done", mediaId: media.id, createdAt: new Date().toISOString() },
  });
  await updateProject(p.id, (current) => { current.shots.push(s); });
  const audit = await runTemporalAudit(p.id, s.id, "gen_t");
  assert.equal(audit.checks.duration?.status, "pass");
  assert.equal(audit.checks.cuts?.status, "pass");
  assert.equal(audit.checks.dialogue?.status, "pass");
  assert.equal(audit.checks.audio?.status, "pass");
  assert.equal(audit.samples.length, 3);
  assert.ok(audit.samples.every((sample) => !!sample.mediaId));
  assert.ok(Math.abs(audit.detectedCutsS[0] - 1) <= 0.35);
  const saved = (await getProject(p.id))!.shots[0];
  assert.equal(saved.temporalAudits?.gen_t?.id, audit.id);
  delete process.env.RIUI_DATA_DIR;
});
