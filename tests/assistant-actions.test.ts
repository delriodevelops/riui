import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Asset } from "@/lib/domain/types";
import type { ChatResponse, LLMProvider, ToolCall } from "@/lib/llm/types";
import { elena } from "./fixtures";

let store: typeof import("@/lib/store/store");
let actions: typeof import("@/lib/assistant/actions");
let assistant: typeof import("@/lib/assistant/assistant");
let mcp: typeof import("@/lib/mcp/server");
let dataDir = "";

before(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), "riui-actions-"));
  process.env.RIUI_DATA_DIR = dataDir;
  store = await import("@/lib/store/store");
  actions = await import("@/lib/assistant/actions");
  assistant = await import("@/lib/assistant/assistant");
  mcp = await import("@/lib/mcp/server");
});

after(async () => {
  delete process.env.RIUI_DATA_DIR;
  await rm(dataDir, { recursive: true, force: true });
});

async function makeAsset(label: string): Promise<Asset> {
  const unique = store.newId("a").slice(2, 9);
  return {
    ...structuredClone(elena),
    id: `ast_${unique}`,
    slug: `elena-${unique}`,
    name: `Elena ${label}`,
    refs: elena.refs.map((ref) => ({ ...ref })),
    createdAt: store.now(),
    updatedAt: store.now(),
  };
}

async function makeProject(label: string, asset?: Asset): Promise<{ projectId: string; asset: Asset; shotId: string }> {
  const created = await store.createProject({ name: `P1.5 ${label}` });
  const a = asset ?? (await makeAsset(label));
  const existing = await store.getLibrary();
  if (!existing.assets.some((item) => item.id === a.id)) await store.updateLibrary((library) => void library.assets.push(a));
  const s = store.newShot({
    title: `Plano ${label}`,
    description: "Elena espera bajo el reloj.",
    action: "She stands still under the clock, glancing at the train doors.",
    camera: "Locked-off at eye level, 4 m away",
    lens: "47° (50mm)",
    assetIds: [a.id],
  });
  await store.updateProject(created.id, (project) => {
    project.assetIds = [a.id];
    project.shots = [s];
  });
  return { projectId: created.id, asset: a, shotId: s.id };
}

function scriptedLLM(responses: (ChatResponse | (() => ChatResponse))[]): LLMProvider & { calls: () => number } {
  let index = 0;
  return {
    id: "scripted",
    label: "Scripted",
    defaultModel: "scripted",
    available: () => true,
    listModels: async () => [],
    calls: () => index,
    async chat() {
      const next = responses[Math.min(index, responses.length - 1)];
      index++;
      return typeof next === "function" ? next() : next;
    },
  };
}

const call = (id: string, name: string, args: Record<string, unknown>): ToolCall => ({ id, name, arguments: args });

test("an edit is proposed with a field diff, applied exactly, read back and undoable", async () => {
  const { projectId, shotId } = await makeProject("aplicar");
  const original = (await store.getProject(projectId))!.shots[0].action;
  const action = await actions.prepareToolAction(projectId, "update_shot", { id: shotId, action: "She turns toward the platform edge." });

  assert.equal(action.status, "proposed");
  assert.equal(action.risk, "routine");
  const change = action.changes.find((item) => item.scope === "shot" && item.entityId === shotId);
  assert.ok(change, "the shot appears in the readable diff");
  const field = change.fields.find((item) => item.path === "action");
  assert.deepEqual([field?.before, field?.after], [original, "She turns toward the platform edge."]);
  assert.ok(action.impact.affectedShotIds.includes(shotId));
  assert.ok(action.evidence.contextHash);
  assert.equal((await store.getProject(projectId))!.shots[0].action, original, "proposing writes no project data");

  const applied = await actions.applyAction(projectId, action.id);
  assert.equal(applied.status, "verified");
  assert.equal(applied.verification?.ok, true);
  assert.equal(applied.verification?.mismatches, undefined);
  assert.ok(applied.history.some((entry) => entry.status === "executed"));
  assert.ok(applied.tools.some((entry) => entry.tool === "verify" && entry.ok));
  assert.equal((await store.getProject(projectId))!.shots[0].action, "She turns toward the platform edge.");

  const undone = await actions.undoAction(projectId, action.id);
  assert.equal(undone.status, "verified");
  assert.equal(undone.undoOf, action.id);
  const afterUndo = await store.getProject(projectId);
  assert.equal(afterUndo!.shots[0].action, original);
  const originalRecord = afterUndo!.assistantActions!.find((item) => item.id === action.id);
  assert.equal(originalRecord?.undoneBy, undone.id);

  const redone = await actions.undoAction(projectId, undone.id);
  assert.equal(redone.status, "verified");
  const afterRedo = (await store.getProject(projectId))!;
  assert.equal(afterRedo.shots[0].action, "She turns toward the platform edge.");
  assert.equal(afterRedo.assistantActions!.find((item) => item.id === action.id)?.undoneBy, undefined);
});

test("significant changes are flagged and a stale preview cannot overwrite a later edit", async () => {
  const { projectId, shotId } = await makeProject("conflicto");
  const action = await actions.prepareToolAction(projectId, "update_shot", {
    id: shotId,
    action: "A new action.",
    camera: "A new camera position.",
    lens: "40° (45mm)",
    notes: "A new note.",
  });
  assert.equal(action.risk, "significant");
  assert.ok(action.riskReasons.some((reason) => /4 campos/.test(reason)));
  await store.updateProject(projectId, (project) => void (project.shots[0].action = "Edited by the user meanwhile."));

  const conflict = await actions.applyAction(projectId, action.id);
  assert.equal(conflict.status, "failed");
  assert.equal(conflict.conflict, true);
  const project = (await store.getProject(projectId))!;
  assert.equal(project.shots[0].action, "Edited by the user meanwhile.", "a stale proposal must not overwrite later edits");
  assert.equal(project.shots[0].notes, "", "none of the stale slots were partially applied");
});

test("invalid edits and no-ops are recorded truthfully", async () => {
  const { projectId, shotId } = await makeProject("invalida");
  const invalid = await actions.prepareToolAction(projectId, "update_shot", { id: shotId, assetIds: ["missing_asset"] });
  assert.equal(invalid.status, "failed");
  assert.match(invalid.error ?? "", /no existe/);
  assert.equal(invalid.changes.length, 0);
  assert.equal(invalid.tools[0].ok, false);
  const afterInvalid = (await store.getProject(projectId))!;
  assert.equal(afterInvalid.shots[0].assetIds.length, 1);
  assert.equal(afterInvalid.assistantActions?.some((item) => item.id === invalid.id), true, "failed executions are durable");

  const noop = await actions.prepareToolAction(projectId, "update_script", { script: "" });
  assert.equal(noop.status, "verified");
  assert.equal(noop.changes.length, 0);
  assert.ok(noop.verification?.ok);
  assert.ok(noop.checks.some((check) => check.rule === "no-op"));
});

test("the assistant stops on a significant proposal and applies routine edits only after verification", async () => {
  const proposedProject = await makeProject("propuesta");
  const significant = scriptedLLM([
    { content: "", toolCalls: [call("c1", "update_script", { script: "Un guion nuevo." })] },
    { content: "Hecho, ya está.", toolCalls: [] },
  ]);
  const proposedTurn = await assistant.runAssistantWithTestLLM(
    proposedProject.projectId,
    [{ role: "user", content: "Reescribe el guion completo." }],
    significant,
  );
  assert.equal(significant.calls(), 1, "the loop stops and waits for confirmation");
  assert.match(proposedTurn.reply, /No se ha aplicado nada/);
  assert.equal((await store.getProject(proposedProject.projectId))!.script, "", "a proposed edit never writes");
  const proposed = (await store.getProject(proposedProject.projectId))!.assistantActions![0];
  assert.equal(proposed.status, "proposed");
  assert.equal(proposed.actor, "assistant");

  const routineProject = await makeProject("rutina");
  const routine = scriptedLLM([
    { content: "", toolCalls: [call("c2", "update_shot", { id: routineProject.shotId, action: "She lowers her gaze." })] },
    { content: "Listo, hecho.", toolCalls: [] },
  ]);
  const routineTurn = await assistant.runAssistantWithTestLLM(
    routineProject.projectId,
    [{ role: "user", content: "Cambia la acción del plano." }],
    routine,
  );
  assert.match(routineTurn.reply, /aplicado y verificado/);
  assert.ok(!routineTurn.reply.includes("Listo, hecho"));
  const verified = (await store.getProject(routineProject.projectId))!.assistantActions![0];
  assert.equal(verified.status, "verified");
  assert.equal((await store.getProject(routineProject.projectId))!.shots[0].action, "She lowers her gaze.");
  assert.equal(verified.actor, "assistant");
});

test("failed tool executions never become success claims", async () => {
  const { projectId, shotId } = await makeProject("fallo");
  const llm = scriptedLLM([
    { content: "", toolCalls: [call("c1", "update_shot", { id: shotId, assetIds: ["missing_asset"] })] },
    { content: "Hecho, ya está aplicado.", toolCalls: [] },
  ]);
  const turn = await assistant.runAssistantWithTestLLM(projectId, [{ role: "user", content: "Cambia el reparto del plano." }], llm);
  assert.match(turn.reply, /No pude completar/);
  assert.ok(!turn.reply.includes("Hecho"));
  const project = (await store.getProject(projectId))!;
  assert.equal(project.assistantActions?.[0].status, "failed");
  assert.equal(project.assistantActions?.[0].error?.includes("no existe"), true);
  assert.equal(project.shots[0].assetIds[0], project.assetIds[0]);
});

test("skill reads are recorded as consulted context, separate from validation", async () => {
  const { projectId, shotId } = await makeProject("skill");
  const llm = scriptedLLM([
    { content: "", toolCalls: [call("c1", "read_skill", { id: "castkit-v1" })] },
    { content: "", toolCalls: [call("c2", "update_shot", { id: shotId, action: "She adjusts her coat." })] },
    { content: "Hecho.", toolCalls: [] },
  ]);
  await assistant.runAssistantWithTestLLM(projectId, [{ role: "user", content: "Cambia la acción del plano." }], llm);
  const action = (await store.getProject(projectId))!.assistantActions![0];
  const skill = action.evidence.skills.find((entry) => entry.id === "castkit-v1");
  assert.ok(skill, "read_skill is evidence");
  assert.equal(skill.trigger, "tool");
  assert.equal(skill.loadedInto, "assistant");
  assert.ok(action.evidence.context.some((entry) => entry.label.includes("castkit-v1")));
  assert.ok(action.evidence.skills.some((entry) => entry.loadedInto === "validation"), "the server also checks relevant skills");
});

test("impact covers shared assets in other projects and asks for confirmation", async () => {
  const asset = await makeAsset("compartida");
  const first = await makeProject("origen", asset);
  const second = await makeProject("destino", asset);
  const action = await actions.prepareToolAction(first.projectId, "update_asset", {
    id: asset.id,
    description: "A woman with short hair in a long garnet wool coat.",
  });
  assert.equal(action.status, "proposed");
  assert.equal(action.risk, "significant");
  assert.ok(action.impact.affectedProjectIds.includes(first.projectId));
  assert.ok(action.impact.affectedProjectIds.includes(second.projectId));
  assert.ok(action.riskReasons.some((reason) => /2 proyectos/.test(reason)));
  assert.ok(action.changes.some((change) => change.scope === "asset" && change.entityId === asset.id));
  assert.equal((await store.getLibrary()).assets.find((item) => item.id === asset.id)!.description, asset.description);
  await actions.discardAction(first.projectId, action.id);
  assert.equal((await store.getProject(first.projectId))!.assistantActions![0].status, "discarded");
});

test("the real compiler flags a production-rule violation before a risky edit is applied", async () => {
  // Without an attached reference the asset description travels into the shot prompt, so the
  // linter sees the character name written in it.
  const bare = { ...(await makeAsset("regla")), refs: [] };
  const { projectId, asset, shotId } = await makeProject("regla", bare);
  const action = await actions.prepareToolAction(projectId, "update_asset", {
    id: asset.id,
    description: `${asset.name} stands very still in a long garnet wool coat.`,
  });
  const issue = action.checks.find((check) => check.rule === "no-names");
  assert.ok(issue, "the no-names rule comes from the real prompt compiler/linter");
  assert.equal(issue.shotId, shotId);
  assert.equal(action.risk, "significant");
  assert.ok(action.riskReasons.some((reason) => reason.includes("no-names")));
  // The craft rule remains advisory per the product constitution, but it is
  // visible and requires confirmation; it is never silently auto-applied.
  assert.equal(action.status, "proposed");
  assert.equal((await store.getLibrary()).assets.find((item) => item.id === asset.id)!.description, asset.description);
  await actions.discardAction(projectId, action.id);
});

test("MCP exposes the same proposal, confirmation and verification protocol", async () => {
  const { projectId } = await makeProject("mcp");
  const listed = await mcp.handleRpc({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.ok(listed && "result" in listed);
  const names = ((listed.result as { tools: { name: string }[] }).tools).map((tool) => tool.name);
  assert.ok(names.includes("apply_action"));
  assert.ok(names.includes("list_actions"));

  const call = async (id: number, name: string, args: Record<string, unknown>) => {
    const response = await mcp.handleRpc({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
    assert.ok(response && "result" in response);
    const text = (response.result as { content: { text: string }[] }).content[0].text;
    return JSON.parse(text) as Record<string, unknown>;
  };
  const proposed = await call(2, "update_script", { projectId, script: "MCP script draft." });
  assert.equal(proposed.status, "proposed");
  assert.equal(proposed.requiresConfirmation, true);
  assert.equal((await store.getProject(projectId))!.script, "", "MCP cannot apply a significant edit in the first call");
  const applied = await call(3, "apply_action", { projectId, actionId: proposed.actionId });
  assert.equal(applied.status, "verified");
  assert.equal(applied.noop, false);
  assert.equal(applied.undoable, true);
  assert.ok((applied.verification as { ok?: boolean; checks?: unknown[] })?.ok);
  assert.ok(((applied.verification as { checks?: unknown[] }).checks ?? []).length > 0, "MCP exposes read-back checks");
  assert.equal((await store.getProject(projectId))!.script, "MCP script draft.");
  const noop = await call(4, "update_script", { projectId, script: "MCP script draft." });
  assert.equal(noop.status, "verified");
  assert.equal(noop.noop, true);
  assert.equal(noop.undoable, false);
  assert.match(String(noop.next), /already matched/i);
});

test("impact reports existing output that would become stale, without regenerating it", async () => {
  const { projectId, shotId } = await makeProject("vigencia");
  const { buildContext, compileShotImage } = await import("@/lib/prompting");
  const { dependenciesFor } = await import("@/lib/prompting/dependencies");
  const project = (await store.getProject(projectId))!;
  const library = await store.getLibrary();
  const shot = project.shots[0];
  const ctx = buildContext(project, library.assets, shot);
  const compiled = compileShotImage(ctx);
  const generation = {
    id: "gen_current",
    kind: "image" as const,
    provider: "mock",
    model: compiled.model,
    prompt: compiled.prompt,
    refs: compiled.refs.map((ref) => ref.mediaId),
    params: { dependencies: dependenciesFor(ctx, "keyframe", compiled) },
    status: "done" as const,
    mediaId: "med_current",
    createdAt: store.now(),
  };
  await store.updateProject(projectId, (current) => {
    current.shots[0].keyframe = generation;
    current.shots[0].approved = true;
  });

  const action = await actions.prepareToolAction(projectId, "update_shot", { id: shotId, action: "She steps toward the platform edge." });
  assert.equal(action.risk, "significant");
  assert.ok(action.impact.staleGenerations.some((entry) => entry.generationId === "gen_current" && entry.status === "stale"));
  assert.ok(action.riskReasons.some((reason) => reason.includes("resultado")));
  assert.equal(action.status, "proposed", "a change that invalidates an existing output waits for confirmation");
  await actions.discardAction(projectId, action.id);
  const after = (await store.getProject(projectId))!;
  assert.equal(after.shots[0].keyframe?.id, "gen_current", "the existing take is preserved");
  assert.equal(after.shots[0].action, project.shots[0].action);
});

test("get_project exposes the prompt-relevant fields the assistant can reason about", async () => {
  const { projectId } = await makeProject("contexto");
  const result = await assistant.runTool(projectId, "get_project", {});
  const project = result.result as {
    shots: Record<string, unknown>[];
    assets: { refs: Record<string, unknown>[] }[];
    recentActions: unknown[];
  };
  for (const field of ["cuts", "lightState", "fromKeyframe", "endStates", "editOf", "cameraViewId", "axisSide"]) {
    assert.ok(field in project.shots[0], `get_project includes shot.${field}`);
  }
  for (const field of ["mediaId", "view", "light", "facePanelOnly"]) assert.ok(field in project.assets[0].refs[0], `get_project includes ref.${field}`);
  assert.ok(Array.isArray(project.recentActions));
});

test("a task routes relevant skills into the assistant context automatically", async () => {
  const { projectId } = await makeProject("enrutar");
  let system = "";
  const llm: LLMProvider = {
    id: "capture",
    label: "Capture",
    defaultModel: "capture",
    available: () => true,
    listModels: async () => [],
    async chat(req) {
      system = req.system;
      return { content: "Lo reviso.", toolCalls: [] };
    },
  };
  await assistant.runAssistantWithTestLLM(projectId, [{ role: "user", content: "Revisa el vestuario del personaje y su hoja de referencias." }], llm);
  assert.match(system, /Skills cargadas automáticamente: castkit-v1/);
  assert.match(system, /riui-asset-memory/);
  assert.match(system, /ESTADO CANÓNICO DE LAS ACCIONES RECIENTES/);
});

test("undo refuses to overwrite an edit made afterwards", async () => {
  const { projectId, shotId } = await makeProject("deshacer-conflicto");
  const action = await actions.prepareToolAction(projectId, "update_shot", { id: shotId, action: "Action from the assistant." });
  await actions.applyAction(projectId, action.id);
  await store.updateProject(projectId, (project) => void (project.shots[0].action = "Action edited later by the user."));
  const undo = await actions.undoAction(projectId, action.id);
  assert.equal(undo.status, "failed");
  assert.equal(undo.conflict, true);
  assert.match(undo.error ?? "", /No se puede deshacer/);
  const after = (await store.getProject(projectId))!;
  assert.equal(after.shots[0].action, "Action edited later by the user.");
  assert.equal(after.assistantActions!.find((item) => item.id === action.id)?.undoneBy, undefined);
});
