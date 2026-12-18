import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Asset, Project } from "@/lib/domain/types";
import { blockingIssues, buildContext, compileShotVideo } from "@/lib/prompting";

test("the eight HANAMI clips compile within the provider limit with their dialogue and screen order", () => {
  const { project, assets } = JSON.parse(readFileSync(new URL("../demo/hanami/project.demo.json", import.meta.url), "utf8")) as {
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
