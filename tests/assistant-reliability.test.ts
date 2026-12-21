import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Asset } from "@/lib/domain/types";
import type { ChatResponse, LLMProvider, ToolCall } from "@/lib/llm/types";
import { elena, tomas } from "./fixtures";

test("only verified replies to the current intake close questions, including nested quotes", async () => {
  const { pendingIntake } = await import("@/lib/domain/intake-questions");
  const q = "Las manos son «enguantadas». ¿Color?";
  const report = { at: "2026-12-20T12:00:00Z", questions: [q, "¿Reloj?"], created: [], summary: "" };
  const action = { createdAt: "2026-12-20T12:01:00Z", status: "verified" as const, request: `Sobre «${q}»: Marrón` };
  assert.deepEqual(pendingIntake(report, [action])?.questions, ["¿Reloj?"]);
  for (const change of [{ status: "proposed" as const }, { status: "failed" as const }, { undoneBy: "undo" }, { createdAt: "2026-12-19T13:00:00Z" }, { request: `Sobre «${q}»:  ` }]) {
    assert.equal(pendingIntake(report, [{ ...action, ...change }])?.questions.length, 2);
  }
  assert.equal(report.questions.length, 2);
});

let store: typeof import("@/lib/store/store");
let actions: typeof import("@/lib/assistant/actions");
let assistant: typeof import("@/lib/assistant/assistant");
let runs: typeof import("@/lib/assistant/runs");
let mcp: typeof import("@/lib/mcp/server");
let dataDir = "";

test("assistant loads continuity and geography for a shot request with several topics", async () => {
  const { suggestSkills, skillContextWithEvidence } = await import("@/lib/assistant/knowledge");
  assert.equal(suggestSkills("Corrige la transición").at(0), "riui-continuity-planning");
  const ids = suggestSkills("Revisa el plano, la geografía, el vestuario, la voz y las referencias.");
  assert.ok(ids.includes("riui-continuity-planning"));
  assert.ok(ids.includes("riui-spatial-continuity"));
  const context = await skillContextWithEvidence(ids);
  assert.deepEqual(context.loaded.map(({ id }) => id), ids);
  assert.match(context.text, /Propose explicit before\/during\/after events/);
});

before(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), "riui-reliability-"));
  process.env.RIUI_DATA_DIR = dataDir;
  store = await import("@/lib/store/store");
  actions = await import("@/lib/assistant/actions");
  assistant = await import("@/lib/assistant/assistant");
  runs = await import("@/lib/assistant/runs");
  mcp = await import("@/lib/mcp/server");
});

after(async () => {
  delete process.env.RIUI_DATA_DIR;
  await rm(dataDir, { recursive: true, force: true });
});

async function makeAsset(base: Asset, label: string): Promise<Asset> {
  const unique = store.newId("a").slice(2, 9);
  return { ...structuredClone(base), id: `ast_${unique}`, slug: `${base.slug}-${unique}`, name: `${base.name} ${label}`, refs: base.refs.map((ref) => ({ ...ref })), createdAt: store.now(), updatedAt: store.now() };
}

async function makeProject(label: string, extraAssets: Asset[] = []): Promise<{ projectId: string; asset: Asset; shotId: string }> {
  const created = await store.createProject({ name: `P1.5 rel ${label}` });
  const a = await makeAsset(elena, label);
  const existing = await store.getLibrary();
  const additions = [a, ...extraAssets].filter((asset) => !existing.assets.some((item) => item.id === asset.id));
  if (additions.length) await store.updateLibrary((library) => void library.assets.push(...additions));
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

const toolCall = (id: string, name: string, args: Record<string, unknown>): ToolCall => ({ id, name, arguments: args });

test("read-only turns persist their tools, context and skill truncation, and history survives reloads", async () => {
  const { projectId } = await makeProject("lectura");
  const llm = scriptedLLM([
    { content: "", toolCalls: [toolCall("c1", "get_project", {})] },
    { content: "El proyecto tiene un plano y el guion está vacío.", toolCalls: [] },
  ]);
  const turn = await assistant.runAssistantWithTestLLM(
    projectId,
    [{ role: "user", content: "Revisa el guion y el vestuario del personaje." }],
    llm,
  );
  assert.ok(turn.runId, "the turn returns its durable run id");
  assert.equal(turn.actions.length, 0);
  const list = await runs.listRuns(projectId);
  assert.equal(list.length, 1);
  const run = list[0];
  assert.equal(run.id, turn.runId);
  assert.equal(run.actor, "assistant");
  assert.equal(run.status, "completed");
  assert.equal(run.model, "scripted");
  assert.equal(run.request, "Revisa el guion y el vestuario del personaje.");
  assert.equal(run.reply, turn.reply);
  assert.equal(run.steps, 2);
  assert.equal(run.tools.length, 1);
  assert.equal(run.tools[0].tool, "get_project");
  assert.equal(run.tools[0].kind, "read");
  assert.equal(run.tools[0].ok, true);
  assert.ok(run.tools[0].argsDigest);
  assert.match(run.tools[0].resultSummary ?? "", /1 planos/);
  assert.ok(run.context.some((entry) => entry.label.includes("get_project")));
  assert.ok(run.actionIds.length === 0);

  // Auto-loaded skills stay bounded in what the model saw and say so.
  const castkit = run.skills.find((skill) => skill.id === "castkit-v1");
  assert.ok(castkit, "routing loaded the costume skill");
  assert.equal(castkit.trigger, "auto");
  assert.equal(castkit.consulted, true);
  assert.equal(castkit.relevant, true);
  assert.equal(castkit.chars, 7000);
  assert.ok((castkit.fullChars ?? 0) > 7000);
  assert.equal(castkit.truncated, true);

  // A short follow-up keeps the topic from the most recent messages.
  let system = "";
  const capture: LLMProvider = {
    id: "capture",
    label: "Capture",
    defaultModel: "capture",
    available: () => true,
    listModels: async () => [],
    async chat(req) {
      system = req.system;
      return { content: "Sigo con el vestuario.", toolCalls: [] };
    },
  };
  await assistant.runAssistantWithTestLLM(
    projectId,
    [
      { role: "user", content: "Revisa el vestuario del personaje y su hoja de referencias." },
      { role: "assistant", content: "Tiene una hoja de vestuario." },
      { role: "user", content: "¿Y ahora?" },
    ],
    capture,
  );
  assert.match(system, /castkit-v1/);
  const after = await runs.listRuns(projectId);
  assert.equal(after.length, 2, "read-only follow-up is also persisted");
});

test("failed reads are recorded truthfully and do not enter consulted context", async () => {
  const { projectId } = await makeProject("lectura-fallida");
  const llm = scriptedLLM([
    { content: "", toolCalls: [toolCall("c1", "compile_prompt", { shotId: "missing_shot", kind: "image" })] },
    { content: "No pude encontrar ese plano.", toolCalls: [] },
  ]);
  const turn = await assistant.runAssistantWithTestLLM(projectId, [{ role: "user", content: "Compila el prompt de ese plano." }], llm);
  assert.equal(turn.toolLog[0].ok, false);
  const run = (await runs.getRun(projectId, turn.runId!))!;
  assert.equal(run.tools.length, 1);
  assert.equal(run.tools[0].kind, "read");
  assert.equal(run.tools[0].ok, false);
  assert.match(run.tools[0].error ?? "", /no encontrado/);
  assert.equal(run.context.length, 0, "a failed read is never recorded as consulted context");
  assert.equal(run.status, "completed");
});

test("unsupported success claims are replaced server-side while retaining the model reply", async () => {
  const { projectId } = await makeProject("guardia");
  const llm = scriptedLLM([{ content: "He aplicado y verificado todos los cambios.", toolCalls: [] }]);
  const turn = await assistant.runAssistantWithTestLLM(projectId, [{ role: "user", content: "Cambia la acción del plano." }], llm);
  assert.equal(turn.guardApplied, true);
  assert.match(turn.reply, /No se registró ningún cambio verificado/);
  assert.doesNotMatch(turn.reply, /He aplicado/);
  const run = (await runs.getRun(projectId, turn.runId!))!;
  assert.equal(run.status, "failed");
  assert.equal(run.guardApplied, true);
  assert.equal(run.modelReply, "He aplicado y verificado todos los cambios.");
  assert.equal(run.reply, turn.reply);
});

test("no-op edits are verified without being reported as applied changes", async () => {
  const { projectId } = await makeProject("sin-cambios");
  const llm = scriptedLLM([
    { content: "", toolCalls: [toolCall("c1", "update_script", { script: "" })] },
    { content: "Hecho, ya está.", toolCalls: [] },
  ]);
  const turn = await assistant.runAssistantWithTestLLM(projectId, [{ role: "user", content: "Reescribe el guion vacío." }], llm);
  assert.equal(turn.actions.length, 1);
  assert.equal(turn.actions[0].status, "verified");
  assert.equal(turn.actions[0].noop, true);
  assert.equal(turn.actions[0].changes.length, 0);
  assert.equal(turn.guardApplied, true);
  assert.match(turn.reply, /No había nada que cambiar/);
  assert.doesNotMatch(turn.reply, /He aplicado/);
  assert.equal(turn.changes.length, 0, "a no-op never appears in applied changes");
  const run = (await runs.getRun(projectId, turn.runId!))!;
  assert.equal(run.modelReply, "Hecho, ya está.");
});

test("a mixed turn reports verified and pending work honestly and stops after the pending proposal", async () => {
  const { projectId, shotId } = await makeProject("mixto");
  const llm = scriptedLLM([
    { content: "", toolCalls: [toolCall("c1", "update_shot", { id: shotId, action: "She lowers her gaze." })] },
    { content: "", toolCalls: [toolCall("c2", "update_script", { script: "Un guion nuevo." })] },
    { content: "No debería llegarse a esta respuesta.", toolCalls: [] },
  ]);
  const turn = await assistant.runAssistantWithTestLLM(projectId, [{ role: "user", content: "Cambia la acción y reescribe el guion." }], llm);
  assert.equal(llm.calls(), 2, "the loop stops at the pending proposal");
  assert.match(turn.reply, /He aplicado y verificado un cambio/);
  assert.match(turn.reply, /He preparado una propuesta/);
  assert.match(turn.reply, /No se ha aplicado nada/);
  const project = (await store.getProject(projectId))!;
  assert.equal(project.script, "", "the significant proposal was not written");
  assert.equal(project.shots[0].action, "She lowers her gaze.");
  const run = (await runs.getRun(projectId, turn.runId!))!;
  assert.equal(run.status, "awaiting-confirmation");
  assert.equal(run.tools.length, 2);
  assert.equal(run.tools[0].actionStatus, "verified");
  assert.equal(run.tools[1].actionStatus, "proposed");
  assert.equal(run.tools[1].simulated, true);
  const { currentRun } = await import("@/lib/domain/assistant-runs");
  const actions = new Map(project.assistantActions?.map(action => [action.id, action]));
  assert.equal(currentRun(run, actions).status, "awaiting-confirmation");
  const proposal = actions.get(run.tools[1].actionId!)!;
  actions.set(proposal.id, { ...proposal, status: "verified" });
  const resolved = currentRun(run, actions);
  assert.equal(resolved.status, "completed");
  assert.equal(resolved.tools[1].actionStatus, "verified");
  assert.doesNotMatch(resolved.reply!, /propuesta pendiente|No se ha aplicado/i);
  assert.equal(run.status, "awaiting-confirmation");
});

test("a second mutation in the same step after a pending proposal is recorded as blocked", async () => {
  const { projectId, shotId } = await makeProject("bloqueada");
  const llm = scriptedLLM([
    {
      content: "",
      toolCalls: [
        toolCall("c1", "update_script", { script: "Guion serio." }),
        toolCall("c2", "update_shot", { id: shotId, action: "She runs." }),
      ],
    },
  ]);
  const turn = await assistant.runAssistantWithTestLLM(projectId, [{ role: "user", content: "Reescribe el guion y cambia la acción." }], llm);
  assert.equal(turn.actions.length, 1);
  assert.equal(turn.toolLog.length, 2);
  assert.equal(turn.toolLog[1].ok, false);
  assert.match(turn.toolLog[1].error ?? "", /propuesta pendiente/);
  const run = (await runs.getRun(projectId, turn.runId!))!;
  assert.equal(run.tools.length, 2);
  assert.equal(run.tools[1].kind, "blocked");
  assert.equal(run.tools[1].ok, false);
  assert.equal((await store.getProject(projectId))!.shots[0].action, "She stands still under the clock, glancing at the train doors.");
});

test("step-limit replies keep the verified work visible instead of hiding it", async () => {
  const { projectId, shotId } = await makeProject("limite");
  const loop = Array.from({ length: 12 }, (_, i) => ({
    content: "",
    toolCalls: [toolCall(`c${i}`, "update_shot", { id: shotId, action: i === 0 ? "She steps forward." : "She steps forward." })],
  }));
  const llm = scriptedLLM(loop);
  const turn = await assistant.runAssistantWithTestLLM(projectId, [{ role: "user", content: "Cambia la acción del plano." }], llm);
  assert.equal(llm.calls(), 10);
  assert.match(turn.reply, /He aplicado y verificado un cambio/);
  assert.match(turn.reply, /límite de pasos/);
  const run = (await runs.getRun(projectId, turn.runId!))!;
  assert.equal(run.status, "limit");
  assert.equal(run.tools.length, 10);
});

test("skills distinguish what the model consulted from what validation selected, with real layers", async () => {
  const { projectId, shotId } = await makeProject("skills");
  const llm = scriptedLLM([
    { content: "", toolCalls: [toolCall("c1", "read_skill", { id: "castkit-v1" })] },
    { content: "", toolCalls: [toolCall("c2", "update_shot", { id: shotId, action: "She adjusts her coat." })] },
    { content: "Cambio propuesto.", toolCalls: [] },
  ]);
  const turn = await assistant.runAssistantWithTestLLM(
    projectId,
    [{ role: "user", content: "Revisa el vestuario del personaje y cambia la acción del plano." }],
    llm,
  );
  const action = (await store.getProject(projectId))!.assistantActions!.find((item) => item.id === turn.actionIds[0])!;
  assert.equal(action.status, "verified");
  const castkit = action.evidence.skills.find((skill) => skill.id === "castkit-v1")!;
  assert.equal(castkit.trigger, "tool");
  assert.equal(castkit.consulted, true);
  assert.equal(castkit.relevant, true);
  assert.equal(castkit.loadedInto, "assistant");
  assert.equal(castkit.chars, 40000, "read_skill returns at most its bound");
  assert.ok((castkit.fullChars ?? 0) > 40000);
  assert.equal(castkit.truncated, true);
  assert.ok(castkit.enforcedBy?.some((layer) => layer.includes("compilador")));
  const validationOnly = action.evidence.skills.find((skill) => skill.id === "scenecraft-v1")!;
  assert.ok(validationOnly);
  assert.equal(validationOnly.trigger, "validation");
  assert.equal(validationOnly.loadedInto, "validation");
  assert.equal(validationOnly.consulted, false);
  assert.equal(validationOnly.relevant, true);
  assert.equal(validationOnly.chars, 0);

  const run = (await runs.getRun(projectId, turn.runId!))!;
  const runSkill = run.skills.find((skill) => skill.id === "castkit-v1")!;
  assert.equal(runSkill.consulted, true);
  assert.equal(runSkill.chars, 40000);
  assert.equal(runSkill.truncated, true);
});

test("prompt changes carry before/after excerpts, a bounded diff, reference changes and trace changes", async () => {
  const { projectId, shotId, asset } = await makeProject("diff");
  const action = await actions.prepareToolAction(projectId, "update_shot", { id: shotId, action: "She turns slowly toward the platform edge." });
  const change = action.impact.promptChanges.find((item) => item.slot === "keyframe" && item.shotId === shotId);
  assert.ok(change, "the keyframe prompt change is recorded");
  assert.equal(change.changed, true);
  assert.ok(change.beforeExcerpt?.includes("She stands still under the clock"));
  assert.ok(change.afterExcerpt?.includes("She turns slowly toward the platform edge"));
  assert.ok(change.diff && change.diff.includes("- ") && change.diff.includes("+ "));
  assert.ok(change.diff.length <= 2400);
  assert.ok(change.traceChanges && change.traceChanges.length > 0, "trace value/status changes are reported");
  assert.ok(change.beforeTraceHash && change.afterTraceHash && change.beforeTraceHash !== change.afterTraceHash);
  await actions.discardAction(projectId, action.id);

  const extra = await makeAsset(tomas, "diff");
  await store.updateLibrary((library) => void library.assets.push(extra));
  const refsAction = await actions.prepareToolAction(projectId, "update_shot", { id: shotId, assetIds: [asset.id, extra.id] });
  const refsChange = refsAction.impact.promptChanges.find((item) => item.slot === "keyframe" && item.shotId === shotId);
  assert.ok(refsChange);
  assert.equal(refsChange.refsChanged, true);
  assert.ok((refsChange.afterRefs?.length ?? 0) > (refsChange.beforeRefs?.length ?? 0));
  await actions.discardAction(projectId, refsAction.id);
});

test("edit-time advisory checks catch names and Spanish in loose resources before any prompt exists", async () => {
  const { projectId, asset } = await makeProject("avisos");
  const resourceId = store.newId("r");
  await store.updateProject(projectId, (project) => {
    project.resources.push({
      id: resourceId,
      slug: "nota-suelta",
      name: "Nota suelta",
      mediaId: "m_note",
      type: "image",
      note: "The woman waits near the clock.",
      createdAt: store.now(),
    });
  });
  const action = await actions.prepareToolAction(projectId, "update_resource", {
    id: resourceId,
    note: `${asset.name} espera con una maleta delante de los andenes y está muy quieta.`,
  });
  assert.equal(action.status, "proposed");
  const names = action.checks.find((check) => check.rule === "no-names");
  assert.ok(names, "the character name is flagged even with no compiled prompt change");
  assert.match(names.source ?? "", /edición/);
  assert.ok(action.checks.some((check) => check.rule === "english-text"));
  await actions.discardAction(projectId, action.id);
});

test("@slug resolution uses the same workspace snapshot and canonical get_project exposes errors and library", async () => {
  const { projectId, shotId } = await makeProject("slugs");
  const project = (await store.getProject(projectId))!;
  const shotSlug = project.shots.find((shot) => shot.id === shotId)!.slug;
  const book = await assistant.runTool(projectId, "get_project", {});
  const summary = book.result as { shots: { slug: string }[]; libraryAssetCount: number; contextDigest?: string; actionErrors?: unknown[]; edit?: unknown; lastIntake?: unknown; todo?: unknown[] };
  assert.ok(summary.shots.some((shot) => shot.slug === shotSlug));
  assert.equal(typeof summary.libraryAssetCount, "number");
  assert.ok(summary.contextDigest && summary.contextDigest.length === 16);
  assert.ok(Array.isArray(summary.actionErrors));
  assert.ok(summary.edit === null);
  assert.ok(summary.lastIntake === null);
  assert.ok(Array.isArray(summary.todo));

  const action = await actions.prepareToolAction(projectId, "update_shot", { id: `@${shotSlug}`, action: "She checks the clock." });
  assert.equal(action.status, "proposed");
  assert.equal(action.changes.some((change) => change.scope === "shot" && change.entityId === shotId), true);
  await actions.discardAction(projectId, action.id);
  const compiled = await assistant.runTool(projectId, "compile_prompt", { shotId: `@${shotSlug}`, kind: "image" });
  assert.match(String((compiled.result as { prompt?: string }).prompt ?? ""), /She stands still under the clock/);
});

test("reconciliation verifies interrupted writes, expires stale proposals and fails missing writes", async () => {
  const { projectId, shotId } = await makeProject("reconciliar");
  const interrupted = await actions.prepareToolAction(projectId, "update_shot", { id: shotId, action: "Reconciled action." });
  // Simulate a crash after the write but before verification: the data and
  // the pending marker are on disk, the action was never marked verified.
  await store.updateProject(projectId, (project) => {
    project.shots[0].action = "Reconciled action.";
    const a = project.assistantActions!.find((item) => item.id === interrupted.id)!;
    a.status = "pending";
  });
  const stale = await actions.prepareToolAction(projectId, "update_script", { script: "Stale script proposal." });
  assert.equal(stale.status, "proposed");
  await store.updateProject(projectId, (project) => {
    project.script = "Changed later by the user.";
  });
  const missing = await actions.prepareToolAction(projectId, "update_script", { script: "Never written script." });
  assert.equal(missing.status, "proposed");
  await store.updateProject(projectId, (project) => {
    const a = project.assistantActions!.find((item) => item.id === missing.id)!;
    a.status = "pending";
  });

  const list = await actions.listActions(projectId);
  const reconciled = list.find((item) => item.id === interrupted.id)!;
  assert.equal(reconciled.status, "verified");
  assert.equal(reconciled.verification?.ok, true);
  assert.ok(reconciled.verification?.checks.every((check) => check.ok));
  assert.ok(reconciled.tools.some((tool) => tool.tool === "reconcile" && tool.ok));
  const expired = list.find((item) => item.id === stale.id)!;
  assert.equal(expired.status, "expired");
  assert.match(expired.error ?? "", /caducó/);
  const failed = list.find((item) => item.id === missing.id)!;
  assert.equal(failed.status, "failed");
  assert.match(failed.error ?? "", /reconciliación/i);
});

test("MCP calls are recorded as project runs, including read-only and failed calls", async () => {
  const { projectId } = await makeProject("mcp-runs");
  const call = async (id: number, name: string, args: Record<string, unknown>) => {
    const response = await mcp.handleRpc({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
    assert.ok(response && "result" in response);
    return response.result as { content: { text: string }[]; isError?: boolean };
  };
  await call(1, "get_project", { projectId });
  const failed = await call(2, "apply_action", { projectId, actionId: "act_missing" });
  assert.equal(failed.isError, true);

  const list = await runs.listRuns(projectId);
  assert.equal(list.length, 2);
  const readRun = list.find((run) => run.tools.some((tool) => tool.tool === "get_project"))!;
  assert.equal(readRun.actor, "mcp");
  assert.equal(readRun.status, "completed");
  assert.equal(readRun.tools[0].kind, "read");
  assert.equal(readRun.tools[0].ok, true);
  assert.ok(readRun.context.some((entry) => entry.label.includes("get_project")));
  const failedRun = list.find((run) => run.tools.some((tool) => tool.tool === "apply_action"))!;
  assert.equal(failedRun.actor, "mcp");
  assert.equal(failedRun.status, "failed");
  assert.equal(failedRun.tools[0].ok, false);
  assert.match(failedRun.error ?? "", /no encontrada/);
});

test("durable actions are capped per project, keeping the newest entries", async () => {
  const { projectId } = await makeProject("tope");
  const seed = await actions.prepareToolAction(projectId, "update_shot", { id: (await store.getProject(projectId))!.shots[0].id, action: "Seed." });
  await actions.discardAction(projectId, seed.id);
  await store.updateProject(projectId, (project) => {
    const base = project.assistantActions![0];
    project.assistantActions = Array.from({ length: 200 }, (_, i) => ({
      ...structuredClone(base),
      id: `act_old_${String(i).padStart(3, "0")}`,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
    }));
  });
  const fresh = await actions.prepareToolAction(projectId, "update_script", { script: "" });
  assert.equal(fresh.status, "verified");
  const project = (await store.getProject(projectId))!;
  assert.equal(project.assistantActions!.length, 200);
  assert.equal(project.assistantActions!.some((item) => item.id === "act_old_000"), false);
  assert.equal(project.assistantActions!.at(-1)?.id, fresh.id);
});
