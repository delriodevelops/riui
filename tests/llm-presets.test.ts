import { test } from "node:test";
import assert from "node:assert/strict";
import { LLM_PRESETS, isChatModel, maskKey, toGeminiSchema } from "@/lib/llm/presets";

test("every preset has a unique id, a known API shape and a URL unless it is the custom one", () => {
  const ids = new Set(LLM_PRESETS.map((p) => p.id));
  assert.equal(ids.size, LLM_PRESETS.length);
  for (const p of LLM_PRESETS) {
    assert.ok(["anthropic", "openai", "gemini"].includes(p.api), p.id);
    if (p.id !== "openai-compatible") assert.match(p.baseUrl, /^https?:\/\//, p.id);
    if (!p.needsKey) assert.ok(p.editableBase, `${p.id}: a keyless server must let the user set its URL`);
  }
});

test("toGeminiSchema drops what Gemini rejects and keeps the shape", () => {
  const out = toGeminiSchema({
    type: "object",
    additionalProperties: false,
    required: ["id", "propStates"],
    properties: {
      id: { type: "string", description: "the id" },
      size: { type: ["string", "null"], enum: ["wide", "close"] },
      tags: { type: "array", items: { type: "string" } },
      propStates: { type: "object", additionalProperties: { type: "string" } },
    },
  });
  assert.deepEqual(out, {
    type: "object",
    properties: {
      id: { type: "string", description: "the id" },
      size: { type: "string", nullable: true, enum: ["wide", "close"] },
      tags: { type: "array", items: { type: "string" } },
    },
    required: ["id"],
  });
});

test("toGeminiSchema leaves out parameters for tools without arguments", () => {
  assert.equal(toGeminiSchema({ type: "object", properties: {} }), undefined);
});

test("model lists keep chat models only", () => {
  assert.ok(isChatModel("gpt-5.5"));
  assert.ok(isChatModel("claude-sonnet-5-5"));
  assert.ok(!isChatModel("text-embedding-3-large"));
  assert.ok(!isChatModel("whisper-1"));
  assert.ok(!isChatModel("gpt-image-1"));
});

test("keys are never shown, only their last four characters", () => {
  assert.equal(maskKey("sk-abcdefgh1234"), "••••1234");
  assert.equal(maskKey(""), "");
});
