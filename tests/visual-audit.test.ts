import { test } from "node:test";
import assert from "node:assert/strict";
import { compileShotRepair, buildContext } from "@/lib/prompting";
import { evaluateVisualAudit, readAuditResult } from "@/lib/generation/visual-audit";
import { ASSETS, project, shot } from "./fixtures";
import type { LLMProvider } from "@/lib/llm/types";

test("visual evaluation passes images to the judge and retains unknowns, evidence and a failed-fact repair", async () => {
  const still = { mime: "image/png", data: "still" };
  const anchor = { mime: "image/png", data: "anchor" };
  const owner: LLMProvider = {
    id: "fake", label: "Fake", defaultModel: "vision", available: () => true, listModels: async () => [],
    async chat(request) {
      assert.equal(request.toolChoice, "report_visual_review");
      assert.deepEqual(request.messages[0], { role: "user", content: request.messages[0].content, images: [still, anchor] });
      return { content: "", toolCalls: [{ id: "test", name: "report_visual_review", arguments: {
        checks: [{ fact: "identity", status: "not-visible", evidence: "Espaldas." }, { fact: "props", status: "fail", evidence: "Hay dos maletas." }],
        repair: { fact: "props", target: "The duplicate suitcase", change: "Remove the second suitcase.", protect: "Keep both characters." },
      } }] };
    },
  };
  const result = await evaluateVisualAudit(owner, "vision", {}, [still, anchor]);
  assert.equal(result.checks.identity?.status, "not-visible");
  assert.equal(result.checks.wardrobe?.status, "unknown");
  assert.equal(result.repair?.fact, "props");
  assert.equal(readAuditResult({ checks: [], repair: result.repair }).repair, undefined);
});

test("anchored repairs put the selected frame first and protect unaffected content", () => {
  const s = shot();
  const result = compileShotRepair(buildContext(project([s]), ASSETS, s), {
    generationId: s.keyframe!.id, target: "The platform", change: "Remove the extra suitcase.", protect: "Keep the roof and the cast.",
  }, "google/nano-banana-pro");
  assert.equal(result.refs[0].mediaId, s.keyframe!.mediaId);
  assert.match(result.prompt, /CHANGE: Remove the extra suitcase/);
  assert.match(result.prompt, /KEEP UNCHANGED: Keep the roof and the cast/);
});
