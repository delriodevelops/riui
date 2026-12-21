import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ChatMessage, ChatResponse, LLMProvider } from "@/lib/llm/types";
import { guidanceStatus } from "@/lib/domain/spatial-guidance";
import { compileShotVideo, buildContext } from "@/lib/prompting";

test("the assistant builds a 3D walkthrough scene and its fresh 3D guide in one turn", async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "riui-walkthrough-"));
  process.env.RIUI_DATA_DIR = tmp;
  try {
    const store = await import("@/lib/store/store");
    const { runAssistantWithTestLLM } = await import("@/lib/assistant/assistant");
    const project = await store.createProject({ name: "Showcase test" });
    const brief = {
      title: "Las cuatro puertas",
      durationS: 10,
      character: { name: "La viajera", handle: "the traveller" },
      rooms: [
        { name: "Estación", theme: "old railway station hall", props: ["bench"] },
        { name: "Invernadero", theme: "glass greenhouse", props: ["tree"] },
        { name: "Cine", theme: "red velvet cinema", props: ["screen"] },
        { name: "Azotea", theme: "rooftop at dusk", props: ["water tank"] },
      ],
    };
    let step = 0;
    const llm: LLMProvider & { defaultModel: string; available: () => boolean } = {
      id: "scripted-walkthrough",
      label: "Scripted",
      defaultModel: "scripted",
      available: () => true,
      listModels: async () => [],
      async chat({ messages }: { messages: ChatMessage[] }): Promise<ChatResponse> {
        step += 1;
        if (step === 1) return { content: "", toolCalls: [{ id: "call-1", name: "create_walkthrough_scene", arguments: brief }] };
        if (step === 2) return { content: "", toolCalls: [{ id: "call-2", name: "get_project", arguments: {} }] };
        if (step === 3) {
          const toolMessages = messages.filter((message) => message.role === "tool");
          const last = toolMessages[toolMessages.length - 1];
          const summary = JSON.parse(String(last?.content ?? "{}"));
          const shotId = summary.shots?.[0]?.id;
          assert.ok(shotId, "get_project exposes the new shot id");
          return { content: "", toolCalls: [{ id: "call-3", name: "render_spatial_guide", arguments: { shotId, kind: "rgb" } }] };
        }
        return { content: "Listo: la escena 3D y su guía visual están preparadas.", toolCalls: [] };
      },
    };
    const turn = await runAssistantWithTestLLM(project.id, [{ role: "user", content: "Haz una escena 3D con cuatro habitaciones y puertas hasta una azotea." }], llm as never);
    assert.equal(turn.toolLog.find((entry) => entry.name === "render_spatial_guide")?.ok, true);
    const action = turn.actions.find((entry) => entry.tool === "create_walkthrough_scene");
    assert.equal(action?.status, "verified", "the walkthrough tool is applied and verified in the same turn");
    const saved = await store.getProject(project.id);
    const library = await store.getLibrary();
    assert.equal(saved!.shots.length, 1);
    const shot = saved!.shots[0];
    assert.equal(shot.title, "Las cuatro puertas");
    assert.equal(shot.duration, 10);
    assert.equal(shot.locationJourney?.length, 4);
    assert.equal(saved!.spatialScenes?.length, 4);
    assert.equal(library.assets.filter((asset) => asset.kind === "location").length, 4);
    const assets = Object.fromEntries(library.assets.map((asset) => [asset.id, asset]));
    const guide = guidanceStatus(saved!, shot, assets, { aspect: saved!.settings.aspect });
    assert.ok(guide.fresh, "the assistant left a fresh 3D guidance resource for the shot");
    assert.equal(guide.fresh?.spatialGuidance?.providerId, "server-svg-guide");
    const ctx = buildContext(saved!, library.assets, shot);
    const compiled = compileShotVideo(ctx, "bytedance/seedance-2-6");
    assert.ok(compiled.refs.some((ref) => ref.role === "spatial-guide"), "the fresh 3D guide attaches to compatible video prompts");
    assert.equal(compiled.startFrame, undefined, "no keyframe: the clip is animated from the 3D guide and references");
    assert.ok(compiled.refVideos.length >= 0);
  } finally {
    delete process.env.RIUI_DATA_DIR;
    await rm(tmp, { recursive: true, force: true });
  }
});
