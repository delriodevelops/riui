import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Asset, Project } from "@/lib/domain/types";
import { blockingIssues, buildContext, compileShotVideo } from "@/lib/prompting";

test("the eight HANAMI clips compile within the provider limit with their dialogue and screen order", () => {
  const { project, assets } = JSON.parse(
    readFileSync(new URL("../demo/hanami/project.demo.json", import.meta.url), "utf8"),
  ) as {
    project: Project;
    assets: Asset[];
  };
  assert.equal(project.shots.length, 8);
  for (const shot of project.shots) {
    const compiled = compileShotVideo(buildContext(project, assets, shot));
    assert.deepEqual(blockingIssues(compiled.issues), [], shot.title);
    assert.match(compiled.prompt, /SCREEN POSITIONS/);
    assert.match(compiled.prompt, /NO ON-SCREEN TEXT/);
    for (const line of shot.dialogue) assert.ok(compiled.prompt.includes(line.line.trim()), shot.title);
  }
});
test("EL ANDÉN keeps both takes, the intake and the rightward departure", () => {
  const { project, assets } = JSON.parse(
    readFileSync(new URL("../demo/el-anden/project.demo.json", import.meta.url), "utf8"),
  ) as { project: Project; assets: Asset[] };
  const shot = project.shots[0];
  assert.equal(shot.cuts?.length, 5);
  assert.equal(project.resources.filter((r) => r.type === "document").length, 1);
  assert.equal(project.resources.find((r) => r.slug === "salida-26")?.mediaId, shot.video?.mediaId);
  assert.equal(project.resources.find((r) => r.slug === "salida-25")?.mediaId, shot.videoVersions[0].mediaId);
  const compiled = compileShotVideo(buildContext(project, assets, shot));
  assert.deepEqual(blockingIssues(compiled.issues), []);
  assert.match(compiled.prompt, /SCREEN LEFT TO SCREEN RIGHT/);
  assert.equal(compiled.startFrame, undefined);
  assert.equal(compiled.endFrame, undefined);
});

test("the guide streams the original cut and all voice sheets without a project", async () => {
  const { GET } = await import("../src/app/api/demo/hanami/[id]/route.ts");
  const { project, assets } = JSON.parse(
    readFileSync(new URL("../demo/hanami/project.demo.json", import.meta.url), "utf8"),
  ) as { project: Project; assets: Asset[] };
  const media = [
    project.resources.find((r) => r.slug === "hanami-final")?.mediaId,
    ...assets.filter((a) => a.voice).map((a) => a.voice?.sheetVideoMediaId),
  ];
  assert.equal(media.length, 4);
  const request = new Request("http://localhost/api/demo/hanami", { headers: { range: "bytes=0-31" } });
  for (const id of media) {
    assert.ok(id);
    const res = await GET(request, { params: Promise.resolve({ id }) });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-type"), "video/mp4");
    assert.equal((await res.arrayBuffer()).byteLength, 32);
  }
  for (const id of ["constructor", "../settings.json", "not-a-demo"]) {
    assert.equal((await GET(request, { params: Promise.resolve({ id }) })).status, 404);
  }
});

test("the player can cancel a seek and request the last bytes of the short", async () => {
  const {GET}=await import("../src/app/api/demo/hanami/[id]/route.ts");
  const {project}=JSON.parse(readFileSync(new URL("../demo/hanami/project.demo.json",import.meta.url),"utf8")) as {project:Project};
  const id=project.resources.find(r=>r.slug==="hanami-final")!.mediaId;
  const read=(range:string)=>GET(new Request("http://localhost/api/demo/hanami",{headers:{range}}),{params:Promise.resolve({id})});
  const first=await read("bytes=100-");
  await first.body?.cancel();
  const tail=await read("bytes=-24");
  assert.equal(tail.status,206);
  assert.equal((await tail.arrayBuffer()).byteLength,24);
  assert.equal((await read("bytes=9999999999-")).status,416);
});
