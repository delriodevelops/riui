import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Asset, Library, Project } from "@/lib/domain/types";
import type {
  ActionCheck,
  ActionContextRead,
  ActionEntityDiff,
  ActionEvidence,
  ActionFieldDiff,
  ActionPatch,
  ActionSkillEvidence,
  ActionToolRecord,
  AssistantAction,
  AssistantActionActor,
  AssistantActionRisk,
} from "@/lib/domain/assistant-actions";
import { MAX_ACTIONS_PER_PROJECT } from "@/lib/domain/assistant-actions";
import { pendingIntake } from "@/lib/domain/intake-questions";
import {
  ActionPatchConflict,
  applyPatch,
  changedFieldCount,
  checkPreconditions,
  computePatch,
  describeChanges,
  stableStringify,
  verifyPatchState,
  type WorkspaceState,
} from "@/lib/domain/action-patch";
import { isValidSlug } from "@/lib/domain/mentions";
import { BadRequest, getLibrary, getProject, listProjects, newId, NotFound, now, updateProject, updateWorkspace } from "@/lib/store/store";
import { analyzeImpact } from "./impact";
import { relevantSkillEvidence, skillsForAction } from "./knowledge";
import { applyToolMutation, clonedWorkspace, MUTATING_TOOLS } from "./tool-mutations";
import { ShotInput } from "./tool-schemas";
import { resolveIdsWith } from "./resolve";

/**
 * Server-authoritative assistant action service.
 *
 * A mutating tool is simulated against a clone. Its diff, checks, evidence and
 * impact become a persistent proposal. Applying writes that exact patch and
 * only "verified" after the values are read back from disk.
 */

export interface PrepareActionInput {
  actor: AssistantActionActor;
  tool: string;
  args: Record<string, unknown>;
  request?: string;
  context?: ActionContextRead[];
  skills?: ActionSkillEvidence[];
  toolCallId?: string;
  durationMs?: number;
}

const sha = (value: unknown) =>
  createHash("sha256")
    .update(typeof value === "string" ? value : stableStringify(value))
    .digest("hex");

const contextHash = (state: WorkspaceState) => {
  const { assistantActions: _actions, updatedAt: _updatedAt, ...project } = state.project;
  return sha({ project, library: state.library });
};

const emptyImpact = () => ({
  affectedShotIds: [],
  affectedProjectIds: [],
  affectedProjects: [],
  promptChanges: [],
  staleGenerations: [],
  summary: "Sin cambios en los prompts.",
});

function baseEvidence(state: WorkspaceState, context: ActionContextRead[] = []): ActionEvidence {
  return {
    contextHash: contextHash(state),
    libraryHash: sha(state.library),
    context: [
      {
        label: `Proyecto «${state.project.name}»`,
        entityType: "project",
        entityId: state.project.id,
        fields: ["biblia", "planos", "recursos", "assets", "ajustes"],
        detail: `${state.project.shots.length} planos · ${state.project.resources.length} recursos`,
      },
      {
        label: "Biblioteca de assets",
        entityType: "library",
        fields: ["assets"],
        detail: `${state.library.assets.length} assets disponibles`,
      },
      ...context,
    ],
    skills: [],
  };
}

function mergeSkills(...groups: ActionSkillEvidence[][]): ActionSkillEvidence[] {
  const out: ActionSkillEvidence[] = [];
  const seen = new Map<string, ActionSkillEvidence>();
  for (const group of groups) {
    for (const item of group) {
      const prior = seen.get(item.id);
      if (prior) {
        if (item.trigger === "tool" || prior.trigger === "tool") prior.trigger = "tool";
        else if (item.trigger === "auto" || prior.trigger === "auto") prior.trigger = "auto";
        prior.loadedInto = prior.loadedInto === item.loadedInto ? prior.loadedInto : "both";
        prior.consulted = !!prior.consulted || !!item.consulted;
        prior.relevant = !!prior.relevant || !!item.relevant;
        prior.chars = Math.max(prior.chars ?? 0, item.chars ?? 0);
        prior.fullChars = Math.max(prior.fullChars ?? 0, item.fullChars ?? 0);
        prior.truncated = !!prior.truncated || !!item.truncated;
        if (item.enforcedBy?.length) prior.enforcedBy = [...new Set([...(prior.enforcedBy ?? []), ...item.enforcedBy])];
      } else {
        const copy = { ...item };
        seen.set(item.id, copy);
        out.push(copy);
      }
    }
  }
  return out;
}

function entityLabel(tool: string, changes: ActionEntityDiff[], before: WorkspaceState, after: WorkspaceState, args: Record<string, unknown>): string {
  const first = changes[0]?.label;
  if (first) {
    if (first.startsWith("Plano")) return first;
    if (first.startsWith("Asset")) return first;
    if (first.startsWith("Recurso")) return first;
  }
  if (tool === "update_script") return "Guion";
  if (tool === "update_bible") return "Biblia";
  if (tool === "add_shot") {
    const created = after.project.shots.find((shot) => !before.project.shots.some((old) => old.id === shot.id));
    return created ? `Plano «${created.title}»` : "Nuevo plano";
  }
  if (tool === "update_shot") {
    const shot = after.project.shots.find((item) => item.id === args.id);
    return shot ? `Plano «${shot.title}»` : "Plano";
  }
  if (tool === "move_shot") {
    const shot = after.project.shots.find((item) => item.id === args.id);
    return shot ? `Plano «${shot.title}»` : "Orden de planos";
  }
  if (tool === "create_asset") {
    const name = typeof args.name === "string" ? args.name : "nuevo";
    return `Asset «${name}»`;
  }
  if (tool === "update_asset") {
    const asset = after.library.assets.find((item) => item.id === args.id);
    return asset ? `Asset «${asset.name}»` : "Asset";
  }
  if (tool === "set_voice") {
    const asset = after.library.assets.find((item) => item.id === args.id);
    return asset ? `Voz de «${asset.name}»` : "Voz";
  }
  if (tool === "update_resource" || tool === "promote_resource") {
    const resource = before.project.resources.find((item) => item.id === args.id);
    return resource ? `Recurso «${resource.name}»` : "Recurso";
  }
  if (tool === "create_walkthrough_scene") return `Escena 3D «${typeof args.title === "string" ? args.title : "recorrido"}»`;
  return "Cambio del proyecto";
}

const VERBS: Record<string, string> = {
  update_script: "Reemplazar",
  update_resource: "Editar",
  promote_resource: "Convertir",
  update_bible: "Actualizar",
  create_asset: "Crear",
  update_asset: "Editar",
  set_voice: "Definir",
  add_shot: "Añadir",
  update_shot: "Editar",
  move_shot: "Mover",
  update_spatial_scene: "Actualizar",
  direct_motion: "Dirigir",
  create_walkthrough_scene: "Construir",
};

function titleFor(tool: string, changes: ActionEntityDiff[], before: WorkspaceState, after: WorkspaceState, args: Record<string, unknown>): string {
  if (tool === "update_script") return "Reemplazar el guion";
  if (tool === "update_bible") return "Actualizar la biblia";
  if (tool === "create_walkthrough_scene") return `Construir la escena 3D «${typeof args.title === "string" ? args.title : "recorrido"}»`;
  if (tool === "direct_motion") return "Dirigir movimiento 3D";
  const label = entityLabel(tool, changes, before, after, args);
  return `${VERBS[tool] ?? "Cambiar"} ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
}

function actionToolRecord(tool: string, args: unknown, ok: boolean, started: number, result?: unknown, error?: string): ActionToolRecord {
  return {
    id: newId("tool"),
    tool,
    ok,
    at: now(),
    durationMs: Math.max(0, Date.now() - started),
    args,
    ...(result !== undefined ? { result } : {}),
    ...(error ? { error } : {}),
    simulated: tool !== "apply" && tool !== "verify",
  };
}

function failedAction(
  projectId: string,
  input: PrepareActionInput,
  before: WorkspaceState | null,
  message: string,
  started: number,
): AssistantAction {
  const at = now();
  const evidence = before ? baseEvidence(before, input.context) : { context: input.context ?? [], skills: input.skills ?? [] };
  evidence.skills = mergeSkills(input.skills ?? []);
  return {
    id: newId("act"),
    projectId,
    createdAt: at,
    updatedAt: at,
    actor: input.actor,
    tool: input.tool,
    title: `No se pudo completar ${input.tool.replaceAll("_", " ")}`,
    ...(input.request ? { request: input.request } : {}),
    status: "failed",
    risk: "routine",
    riskReasons: [],
    changes: [],
    patch: { slots: [] },
    checks: [{ rule: "tool-error", severity: "error", message, source: "ejecución de la herramienta" }],
    impact: emptyImpact(),
    evidence,
    error: message,
    history: [{ status: "failed", at, note: message }],
    tools: [actionToolRecord(input.tool, input.args, false, started, undefined, message)],
  };
}

function validateStructure(before: WorkspaceState, state: WorkspaceState, tool: string, args: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const assetIds = new Set(state.library.assets.map((asset) => asset.id));
  const targetShotId = typeof args.id === "string" ? args.id : undefined;
  if (["add_shot", "update_shot"].includes(tool)) {
    if (tool === "update_shot" && (!targetShotId || !state.project.shots.some((shot) => shot.id === targetShotId))) errors.push("El plano indicado no existe.");
    if (tool === "add_shot" && typeof args.afterShotId === "string" && !state.project.shots.some((shot) => shot.id === args.afterShotId)) errors.push("El plano de referencia para insertar no existe.");
  }
  if (["add_shot", "update_shot"].includes(tool)) {
    const target =
      tool === "add_shot"
        ? state.project.shots.find((shot) => !before.project.shots.some((old) => old.id === shot.id))
        : state.project.shots.find((shot) => shot.id === targetShotId);
    if (target) {
      for (const id of target.assetIds) if (!assetIds.has(id)) errors.push(`El asset «${id}» no existe en la biblioteca.`);
      for (const line of target.dialogue) {
        if (!assetIds.has(line.assetId)) errors.push(`La voz «${line.assetId}» no existe en la biblioteca.`);
      }
      for (const id of Object.keys(target.propStates ?? {})) if (!assetIds.has(id)) errors.push(`El estado se refiere a un asset inexistente: «${id}».`);
      if (target.lightState && !(state.project.bible.lightStates ?? []).some((light) => light.name === target.lightState))
        errors.push(`El estado de luz «${target.lightState}» no existe en la biblia.`);
      const locationIds = target.assetIds.filter((id) => state.library.assets.find((asset) => asset.id === id)?.kind === "location");
      const scenes = state.project.spatialScenes ?? [];
      for (const mode of ["before", "after"] as const) {
        for (const pose of target.blocking?.[mode] ?? []) {
          const poseAsset = state.library.assets.find((asset) => asset.id === pose.assetId);
          if (!poseAsset) errors.push(`El bloqueo inicial/final se refiere a un asset inexistente: «${pose.assetId}».`);
          else if (!target.assetIds.includes(pose.assetId)) errors.push(`El bloqueo incluye «${poseAsset.name}», que no está en el reparto del plano.`);
          if (pose.anchorId && scenes.some((scene) => scene.assetId === locationIds[0] || scene.assetId === poseAsset?.id)) {
            const scene = scenes.find((entry) => entry.assetId === locationIds[0]);
            if (scene && !scene.anchors.some((anchor) => anchor.id === pose.anchorId)) errors.push(`El ancla «${pose.anchorId}» no existe en el plano espacial del lugar.`);
          }
        }
      }
      const cameraId = target.blocking?.camera?.cameraId;
      if (cameraId) {
        const scene = scenes.find((entry) => locationIds.includes(entry.assetId));
        if (scene && !(scene.cameras ?? []).some((camera) => camera.id === cameraId)) errors.push(`La cámara virtual «${cameraId}» no existe en el plano espacial del lugar.`);
      }
      const guidanceResourceId = target.spatialGuidance?.resourceId;
      if (guidanceResourceId) {
        const resource = state.project.resources.find((entry) => entry.id === guidanceResourceId);
        if (!resource) errors.push("La guía espacial indicada no existe en el proyecto.");
        else if (resource.spatialGuidance && resource.spatialGuidance.shotId !== target.id) errors.push("La guía espacial indicada pertenece a otro plano.");
      }
      if (target.cameraViewId && target.cameraViewId !== "selection") {
        const view = (state.project.spatialViews ?? []).find((entry) => entry.id === target.cameraViewId);
        const sceneCamera = scenes.flatMap((entry) => entry.cameras ?? []).find((camera) => camera.id === target.cameraViewId);
        if (!view && !sceneCamera) errors.push(`La vista o cámara «${target.cameraViewId}» no existe en el proyecto.`);
      }
    }
  }
  if (tool === "update_spatial_scene") {
    const assetId = typeof args.assetId === "string" ? args.assetId : "";
    const asset = state.library.assets.find((entry) => entry.id === assetId);
    if (!asset) errors.push("El asset indicado para el plano espacial no existe.");
    else if (asset.kind !== "location") errors.push("Solo un asset de lugar puede tener plano espacial.");
    const scene = state.project.spatialScenes?.find((entry) => entry.assetId === assetId);
    if (scene) {
      for (const [kind, list] of [["ancla", scene.anchors], ["primitiva", scene.geometry ?? []], ["cámara", scene.cameras ?? []]] as const) {
        const ids = list.map((entry) => entry.id);
        if (new Set(ids).size !== ids.length) errors.push(`Hay ids de ${kind} duplicados en el plano espacial.`);
      }
      for (const subject of scene.subjects ?? []) {
        if (!assetIds.has(subject.assetId)) errors.push(`El proxy de sujeto «${subject.assetId}» no existe en la biblioteca.`);
      }
    }
  }
  if (tool === "update_bible" && Array.isArray(args.lightStates)) {
    const names = (args.lightStates as { name?: string }[]).map((light) => light.name ?? "");
    if (new Set(names).size !== names.length) errors.push("Hay nombres de estado de luz duplicados.");
    for (const shot of state.project.shots) {
      if (shot.lightState && !names.includes(shot.lightState)) {
        errors.push(`El plano «${shot.title}» usa el estado de luz «${shot.lightState}», que desaparecería de la biblia.`);
      }
    }
  }
  if (["create_asset"].includes(tool) && typeof args.slug === "string" && args.slug && !isValidSlug(args.slug)) errors.push("El @slug del asset no es válido.");
  return errors;
}

function riskReasons(action: Pick<AssistantAction, "tool" | "changes" | "impact" | "checks">, before: WorkspaceState, after: WorkspaceState): string[] {
  const reasons: string[] = [];
  // The user explicitly asks the assistant to build a whole scene from a brief
  // or to direct the staging of an existing one: it is free (no generation),
  // fully audited, reversible and applied in one routine step so the assistant
  // can render the motion reference the user asked for in the same turn.
  if (action.tool === "create_walkthrough_scene" || action.tool === "direct_motion") return reasons;
  if (action.tool === "update_script") reasons.push("Reemplaza el guion completo.");
  if (action.tool === "promote_resource") reasons.push("Quita el recurso original y lo convierte en otra entidad.");
  if (action.changes.some((change) => change.operation === "delete")) reasons.push("Elimina datos existentes.");
  if (action.changes.some((change) => change.operation === "move")) reasons.push("Cambia el orden de los planos.");
  if (action.impact.affectedProjects.length > 1) reasons.push(`Cambia un asset de biblioteca que afecta a ${action.impact.affectedProjects.length} proyectos.`);
  if (action.impact.staleGenerations.length) reasons.push(`Dejaría ${action.impact.staleGenerations.length} resultado${action.impact.staleGenerations.length === 1 ? "" : "s"} existente${action.impact.staleGenerations.length === 1 ? "" : "s"} sin vigencia.`);
  const spoiledGuidance = action.impact.spatial?.guidance.filter((entry) => entry.previousStatus === "fresh" && entry.status !== "fresh") ?? [];
  if (spoiledGuidance.length) reasons.push(`Dejaría ${spoiledGuidance.length} guía${spoiledGuidance.length === 1 ? "" : "s"} espacial${spoiledGuidance.length === 1 ? "" : "es"} al día sin adjuntar.`);
  if (action.impact.affectedShotIds.length > 1) reasons.push(`Afecta a ${action.impact.affectedShotIds.length} planos.`);
  if (changedFieldCount(action.changes) > 3) reasons.push(`Modifica ${changedFieldCount(action.changes)} campos.`);
  if (action.impact.promptChanges.some((change) => change.error)) reasons.push("El compilador no pudo comprobar todos los prompts afectados.");
  const flagged = action.checks.filter((check) => check.severity === "error" && check.rule !== "compile-error");
  if (flagged.length) {
    const rules = [...new Set(flagged.map((check) => check.rule))];
    reasons.push(`El compilador marca ${flagged.length} incidencia${flagged.length === 1 ? "" : "s"} grave${flagged.length === 1 ? "" : "s"} (${rules.slice(0, 3).join(", ")}).`);
  }
  return [...new Set(reasons)];
}

async function persistNewAction(projectId: string, action: AssistantAction): Promise<void> {
  await updateProject(projectId, (project) => {
    const history = [...(project.assistantActions ?? []), action];
    if (history.length > MAX_ACTIONS_PER_PROJECT && project.lastIntake) {
      // Retire answered questions before their verification leaves the action history.
      project.lastIntake = pendingIntake(project.lastIntake, history.slice(0, -MAX_ACTIONS_PER_PROJECT));
    }
    project.assistantActions = history.slice(-MAX_ACTIONS_PER_PROJECT);
  });
}

function autoSkillEvidence(ids: string[]): Promise<ActionSkillEvidence[]> {
  return relevantSkillEvidence(ids);
}

/** Real layers that ran for this action; never a claim that the model obeyed a skill. */
function enforcementLayers(impact: { promptChanges: unknown[]; checks: ActionCheck[]; spatial?: { scenes: unknown[]; guidance: unknown[] } }): string[] {
  const layers = ["validación estructural del servidor", "relectura de datos"];
  if (impact.promptChanges.length) layers.push("compilador de prompts");
  if (impact.checks.some((check) => check.rule !== "compile-error" && !check.source?.includes("edición"))) layers.push("linter de prompts");
  if (impact.checks.some((check) => check.source?.includes("edición"))) layers.push("avisos de edición");
  if (impact.spatial && (impact.spatial.scenes.length || impact.spatial.guidance.length)) layers.push("validador espacial determinista");
  return layers;
}

/** Resolve @slugs and build a proposal without writing any project data. */
export async function prepareToolAction(projectId: string, rawTool: string, rawArgs: Record<string, unknown>, input: Omit<PrepareActionInput, "tool" | "args"> & { autoApply?: boolean } = { actor: "assistant" }): Promise<AssistantAction> {
  const started = Date.now();
  if (!MUTATING_TOOLS.has(rawTool)) throw new Error(`La herramienta ${rawTool} no modifica datos.`);
  let before: WorkspaceState | null = null;
  try {
    const [project, library] = await Promise.all([getProject(projectId), getLibrary()]);
    if (!project) throw new NotFound("Proyecto no encontrado");
    before = { project, library };
    const args = resolveIdsWith(before.project, before.library.assets, rawArgs);
    const after = clonedWorkspace(before);
    applyToolMutation(after, rawTool, args);
    const structural = validateStructure(before, after, rawTool, args);
    if (structural.length) throw new BadRequest(structural.join(" "));
    const patch = computePatch(before, after);
    const changes = describeChanges(before, after);
    const projects = await listProjects();
    const impact = analyzeImpact(before, after, projects, changes);
    const targetAsset =
      typeof args.id === "string"
        ? before.library.assets.find((asset) => asset.id === args.id)
        : typeof args.assetId === "string"
          ? before.library.assets.find((asset) => asset.id === args.assetId)
          : changes.some((change) => change.scope === "asset") && args.kind
            ? ({ kind: args.kind } as Asset)
            : undefined;
    const requiredSkills = skillsForAction(rawTool, changes, targetAsset?.kind);
    const autoSkills = await autoSkillEvidence(requiredSkills);
    const layers = enforcementLayers(impact);
    const skillMerged = mergeSkills(input.skills ?? [], autoSkills).map((skill) => ({
      ...skill,
      enforcedBy: layers,
    }));
    const evidence: ActionEvidence = {
      ...baseEvidence(before, input.context),
      skills: skillMerged,
    };
    const record = actionToolRecord(rawTool, args, true, started, {
      status: "simulado",
      resumen: changes.length ? `${changes.length} entidad${changes.length === 1 ? "" : "es"} cambiarían` : "sin cambios",
    });
    const at = now();
    const base: AssistantAction = {
      id: newId("act"),
      projectId,
      createdAt: at,
      updatedAt: at,
      actor: input.actor,
      tool: rawTool,
      title: titleFor(rawTool, changes, before, after, args),
      ...(input.request ? { request: input.request } : {}),
      status: "proposed",
      risk: "routine",
      riskReasons: [],
      changes,
      patch,
      checks: impact.checks,
      impact: impact.impact,
      evidence,
      history: [{ status: "proposed", at }],
      tools: [record],
    };
    if (!changes.length) {
      base.status = "verified";
      base.noop = true;
      base.verifiedAt = at;
      base.checks = [...base.checks, { rule: "no-op", severity: "info", message: "El proyecto ya estaba exactamente así. No se escribió nada.", source: "verificación" }];
      base.verification = { at, ok: true, checks: [{ label: "estado solicitado ya presente", ok: true }] };
      base.history.push({ status: "verified", at, note: "Sin cambios que escribir." });
      base.tools[0] = { ...base.tools[0], result: { status: "sin cambios" } };
    } else {
      base.riskReasons = riskReasons(base, before, after);
      base.risk = base.riskReasons.length ? "significant" : "routine";
    }
    await persistNewAction(projectId, base);
    return base;
  } catch (e) {
    if (!before) throw e;
    const failure = failedAction(projectId, { ...input, tool: rawTool, args: rawArgs }, before, (e as Error).message, started);
    await persistNewAction(projectId, failure);
    return failure;
  }
}

function findAction(project: Project, actionId: string): AssistantAction {
  const action = (project.assistantActions ?? []).find((item) => item.id === actionId);
  if (!action) throw new NotFound("Acción del asistente no encontrada");
  return action;
}

function replaceObjectInPlace(target: object, source: object) {
  const t = target as Record<string, unknown>;
  for (const key of Object.keys(t)) delete t[key];
  Object.assign(t, structuredClone(source));
}

function verificationChecks(state: WorkspaceState, patch: ActionPatch) {
  return patch.slots.map((slot) => {
    const expected = slot.afterExists ? slot.after : "ausente";
    const actual = verifyPatchState(state, { slots: [slot] });
    return {
      label: slot.scope === "project" ? `project.${slot.key}` : `${slot.scope}${slot.key ? `.${slot.key}` : ""}`,
      ok: actual.length === 0,
      ...(!actual.length ? {} : { detail: `Se esperaba ${JSON.stringify(expected)?.slice(0, 180)} y se leyó ${JSON.stringify(actual[0].actual)?.slice(0, 180)}` }),
    };
  });
}

/**
 * Apply one proposal exactly as previewed, then read the project and library
 * back from disk. A failed read-back is never marked verified.
 */
export async function applyAction(projectId: string, actionId: string): Promise<AssistantAction> {
  const initial = await getProject(projectId);
  if (!initial) throw new NotFound("Proyecto no encontrado");
  const existing = findAction(initial, actionId);
  if (existing.status === "verified" || existing.status === "failed" || existing.status === "discarded" || existing.status === "expired") return existing;
  if (existing.status !== "proposed") throw new BadRequest("La acción ya no está pendiente de confirmación.");

  const outcome = await updateWorkspace<"conflict" | "applied">(projectId, (project, library) => {
    const action = findAction(project, actionId);
    if (action.status !== "proposed") return "conflict";
    const at = now();
    const state = { project, library };
    const mismatches = checkPreconditions(state, action.patch);
    if (mismatches.length) {
      action.status = "failed";
      action.conflict = true;
      action.error = "Los datos cambiaron desde que se preparó la propuesta. No se aplicó nada.";
      action.updatedAt = at;
      action.history.push({ status: "failed", at, note: "Precondición incumplida: los datos cambiaron." });
      action.tools.push({ id: newId("tool"), tool: "apply", ok: false, at, error: action.error, result: { mismatches }, simulated: false });
      return "conflict";
    }
    action.status = "pending";
    action.confirmedAt = at;
    action.updatedAt = at;
    action.history.push({ status: "pending", at, note: "Confirmada; preparando escritura." });
    action.tools.push({ id: newId("tool"), tool: "apply", ok: true, at, result: "escritura iniciada", simulated: false });
    // Apply to a clone first. If a malformed patch throws halfway through,
    // nothing is written, not even the slots that had already been changed.
    const backupProject = structuredClone(project);
    const backupLibrary = structuredClone(library);
    const trialState = structuredClone(state);
    try {
      applyPatch(trialState, action.patch, "after");
    } catch (e) {
      replaceObjectInPlace(project, backupProject);
      replaceObjectInPlace(library, backupLibrary);
      const failed = findAction(project, actionId);
      failed.status = "failed";
      failed.error = (e as Error).message;
      failed.updatedAt = now();
      failed.history.push({ status: "failed", at: now(), note: failed.error });
      failed.tools.push({ id: newId("tool"), tool: "apply", ok: false, at: now(), error: failed.error, simulated: false });
      return "conflict";
    }
    replaceObjectInPlace(project, trialState.project);
    replaceObjectInPlace(library, trialState.library);
    return "applied";
  });
  if (outcome.value === "conflict") return outcome.project.assistantActions?.find((item) => item.id === actionId) ?? existing;

  // Read back from disk, not from the objects that were just mutated.
  const [projectAfter, libraryAfter] = await Promise.all([getProject(projectId), getLibrary()]);
  if (!projectAfter) throw new NotFound("Proyecto no encontrado al verificar");
  const actionAfter = findAction(projectAfter, actionId);
  const stateAfter = { project: projectAfter, library: libraryAfter };
  const mismatches = verifyPatchState(stateAfter, actionAfter.patch);
  const checks = verificationChecks(stateAfter, actionAfter.patch);
  const at = now();

  if (!mismatches.length) {
    await updateProject(projectId, (project) => {
      const a = findAction(project, actionId);
      if (a.status !== "pending" && a.status !== "executed") return;
      a.status = "verified";
      a.verifiedAt = at;
      a.updatedAt = at;
      a.verification = { at, ok: true, checks };
      a.history.push({ status: "executed", at, note: "Escritura completada; comprobando lo persistido." });
      a.history.push({ status: "verified", at, note: "Los valores leídos coinciden con la propuesta." });
      a.tools.push({ id: newId("tool"), tool: "verify", ok: true, at, result: "lectura de comprobación correcta", simulated: false });
    });
    return findAction((await getProject(projectId))!, actionId);
  }

  // Verification failed. Try to undo only if the slots still equal what this
  // action wrote; if something else changed, report a partial failure instead.
  const error = "La escritura no coincide con lo propuesto después de releerla.";
  let rollback = "not-attempted";
  try {
    const rb = await updateWorkspace<"rolled-back" | "not-safe">(projectId, (project, library) => {
      const state = { project, library };
      const a = findAction(project, actionId);
      if (verifyPatchState(state, a.patch).length) return "not-safe";
      applyPatch(state, a.patch, "before");
      a.status = "failed";
      a.error = `${error} El cambio se revirtió.`;
      a.updatedAt = at;
      a.verification = { at, ok: false, checks, mismatches };
      a.history.push({ status: "executed", at });
      a.history.push({ status: "failed", at, note: "Verificación fallida; cambios revertidos." });
      a.tools.push({ id: newId("tool"), tool: "verify", ok: false, at, error, result: { mismatches }, simulated: false });
      return "rolled-back";
    });
    rollback = rb.value;
  } catch {
    rollback = "failed";
  }
  if (rollback === "not-safe" || rollback === "failed") {
    await updateProject(projectId, (project) => {
      const a = findAction(project, actionId);
      if (a.status !== "pending" && a.status !== "executed") return;
      a.status = "failed";
      a.error = `${error} No se pudo revertir automáticamente; revisa los cambios parciales.`;
      a.updatedAt = at;
      a.verification = { at, ok: false, checks, mismatches };
      a.history.push({ status: "executed", at });
      a.history.push({ status: "failed", at, note: a.error });
      a.tools.push({ id: newId("tool"), tool: "verify", ok: false, at, error: a.error, result: { mismatches }, simulated: false });
    });
  }
  return findAction((await getProject(projectId))!, actionId);
}

export async function discardAction(projectId: string, actionId: string): Promise<AssistantAction> {
  const project = await getProject(projectId);
  if (!project) throw new NotFound("Proyecto no encontrado");
  const current = findAction(project, actionId);
  if (current.status === "discarded") return current;
  if (current.status !== "proposed") throw new BadRequest("Solo se puede descartar una propuesta que aún no se ha aplicado.");
  const at = now();
  await updateProject(projectId, (p) => {
    const a = findAction(p, actionId);
    a.status = "discarded";
    a.updatedAt = at;
    a.history.push({ status: "discarded", at, note: "Descartada por el usuario." });
    a.tools.push({ id: newId("tool"), tool: "discard", ok: true, at, simulated: false });
  });
  return findAction((await getProject(projectId))!, actionId);
}

function reverseField(field: ActionFieldDiff): ActionFieldDiff {
  return {
    ...field,
    change: field.change === "added" ? "removed" : field.change === "removed" ? "added" : field.change,
    before: field.after,
    after: field.before,
  };
}

function reverseChanges(changes: ActionEntityDiff[]): ActionEntityDiff[] {
  return changes.map((change) => ({
    ...change,
    operation: change.operation === "create" ? "delete" : change.operation === "delete" ? "create" : change.operation,
    fields: change.fields.map(reverseField),
  }));
}

function inversePatch(patch: ActionPatch): ActionPatch {
  return {
    slots: patch.slots.map((slot) => ({
      ...slot,
      before: slot.after,
      after: slot.before,
      beforeExists: slot.afterExists,
      afterExists: slot.beforeExists,
    })),
  };
}

/** Create and immediately run an inverse action. Conflicting later edits are never overwritten. */
export async function undoAction(projectId: string, actionId: string): Promise<AssistantAction> {
  const [project, library] = await Promise.all([getProject(projectId), getLibrary()]);
  if (!project) throw new NotFound("Proyecto no encontrado");
  const original = findAction(project, actionId);
  if (original.undoneBy) {
    const existing = (project.assistantActions ?? []).find((item) => item.id === original.undoneBy);
    if (existing) return existing;
  }
  if (original.status !== "verified") throw new BadRequest("Solo se puede deshacer una acción verificada.");
  const at = now();
  const currentState = { project, library };
  const before = clonedWorkspace(currentState);
  const after = clonedWorkspace(currentState);
  const patch = inversePatch(original.patch);
  const mismatches = checkPreconditions(currentState, patch);
  const changes = reverseChanges(original.changes);
  const projects = await listProjects();
  const action: AssistantAction = {
    id: newId("act"),
    projectId,
    createdAt: at,
    updatedAt: at,
    actor: "user",
    tool: "undo",
    title: `Deshacer «${original.title}»`,
    status: "proposed",
    risk: "routine",
    riskReasons: [],
    changes,
    patch,
    checks: [],
    impact: emptyImpact(),
    evidence: {
      ...baseEvidence(currentState, [{ label: `Acción original ${original.id}`, entityType: "context", detail: original.title }]),
      skills: original.evidence.skills,
    },
    undoOf: original.id,
    history: [{ status: "proposed", at, note: "Deshacer solicitado por el usuario." }],
    tools: [actionToolRecord("undo", { originalActionId: actionId }, true, Date.now(), { status: "preparado" })],
  };
  if (mismatches.length) {
    action.status = "failed";
    action.conflict = true;
    action.error = "No se puede deshacer sin sobrescribir cambios posteriores.";
    action.verification = { at, ok: false, checks: [], mismatches };
    action.history = [{ status: "failed", at, note: action.error }];
    await persistNewAction(projectId, action);
    return action;
  }
  try {
    applyPatch(after, patch, "after");
    const impact = analyzeImpact(before, after, projects, changes);
    action.impact = impact.impact;
    action.checks = impact.checks;
    action.evidence.skills = action.evidence.skills.map((skill) => ({
      ...skill,
      enforcedBy: enforcementLayers(impact),
    }));
    action.riskReasons = riskReasons(action, before, after);
    action.risk = action.riskReasons.length ? "significant" : "routine";
  } catch (e) {
    action.status = "failed";
    action.error = (e as Error).message;
    action.history = [{ status: "failed", at, note: action.error }];
    await persistNewAction(projectId, action);
    return action;
  }
  await persistNewAction(projectId, action);
  const applied = await applyAction(projectId, action.id);
  if (applied.status === "verified") {
    await updateProject(projectId, (p) => {
      const a = findAction(p, original.id);
      a.undoneBy = action.id;
      a.updatedAt = now();
      // Undoing an undo restores the earlier action. If that earlier action
      // was the one this undo targeted, it is no longer marked as undone.
      if (original.tool === "undo" && original.undoOf) {
        const restored = (p.assistantActions ?? []).find((item) => item.id === original.undoOf);
        if (restored?.undoneBy === original.id) {
          delete restored.undoneBy;
          restored.updatedAt = now();
        }
      }
    });
  }
  return applied;
}

export interface ReconcileReport {
  verified: string[];
  failed: string[];
  expired: string[];
}

/**
 * Repair interrupted states by reading the workspace back:
 * - pending/executed actions (crash between write and verification) become
 *   verified or failed from the stored values;
 * - proposals whose preconditions no longer hold become expired.
 */
export async function reconcileActions(projectId: string): Promise<ReconcileReport> {
  const report: ReconcileReport = { verified: [], failed: [], expired: [] };
  await updateWorkspace<ReconcileReport>(projectId, (project, library) => {
    const actions = project.assistantActions ?? [];
    const active = actions.filter((action) => action.status === "pending" || action.status === "executed" || action.status === "proposed");
    if (!active.length) return report;
    const state = { project, library };
    const at = now();
    for (const action of active) {
      if (action.status === "pending" || action.status === "executed") {
        const mismatches = verifyPatchState(state, action.patch);
        const checks = verificationChecks(state, action.patch);
        if (!mismatches.length) {
          action.status = "verified";
          action.verifiedAt = at;
          action.updatedAt = at;
          action.verification = { at, ok: true, checks };
          action.history.push({ status: "verified", at, note: "Reconciliada: los datos releídos coinciden con lo propuesto." });
          action.tools.push({ id: newId("tool"), tool: "reconcile", ok: true, at, result: "relectura de reconciliación correcta", simulated: false });
          report.verified.push(action.id);
        } else {
          action.status = "failed";
          action.error = "La reconciliación no encontró los valores propuestos tras una ejecución interrumpida.";
          action.updatedAt = at;
          action.verification = { at, ok: false, checks, mismatches };
          action.history.push({ status: "failed", at, note: action.error });
          action.tools.push({ id: newId("tool"), tool: "reconcile", ok: false, at, error: action.error, result: { mismatches }, simulated: false });
          report.failed.push(action.id);
        }
        continue;
      }
      if (action.status === "proposed") {
        const mismatches = checkPreconditions(state, action.patch);
        if (mismatches.length) {
          action.status = "expired";
          action.error = "Los datos cambiaron desde que se preparó la propuesta; caducó sin aplicarse.";
          action.updatedAt = at;
          action.expiredAt = at;
          action.verification = { at, ok: false, checks: [], mismatches };
          action.history.push({ status: "expired", at, note: action.error });
          report.expired.push(action.id);
        }
      }
    }
    return report;
  });
  return report;
}

/** Newest first. Used by the activity view and the API. */
export async function listActions(projectId: string): Promise<AssistantAction[]> {
  await reconcileActions(projectId);
  const project = await getProject(projectId);
  if (!project) throw new NotFound("Proyecto no encontrado");
  return [...(project.assistantActions ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getAction(projectId: string, actionId: string): Promise<AssistantAction> {
  const project = await getProject(projectId);
  if (!project) throw new NotFound("Proyecto no encontrado");
  return findAction(project, actionId);
}
