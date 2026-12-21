import "server-only";
import { createHash } from "node:crypto";
import type {
  ActionCheck,
  ActionEntityDiff,
  ActionImpact,
  ActionPromptChange,
  ActionSpatialGuidanceEffect,
  ActionSpatialImpact,
  ActionSpatialSceneSummary,
  ActionStaleGeneration,
  PromptSlot,
} from "@/lib/domain/assistant-actions";
import type { Asset, Generation, Project, Shot, SpatialScene } from "@/lib/domain/types";
import { stableStringify, type WorkspaceState } from "@/lib/domain/action-patch";
import { guidanceStatus } from "@/lib/domain/spatial-guidance";
import { buildContext, compileShotEndImage, compileShotImage, compileShotSetImage, compileShotVideo } from "@/lib/prompting";
import { shotFreshness } from "@/lib/prompting/dependencies";
import type { PromptTrace } from "@/lib/prompting/trace";

const hash = (value: unknown) => createHash("sha256").update(typeof value === "string" ? value : stableStringify(value)).digest("hex");

const EXCERPT_LIMIT = 1200;
const DIFF_LIMIT = 2400;
const DIFF_LINES = 16;

const excerpt = (text: string, max = EXCERPT_LIMIT) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** Deterministic bounded line diff based on common prefix/suffix trimming. */
export function boundedPromptDiff(before: string, after: string): string {
  const a = before.split("\n");
  const b = after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }
  const prefix = start > 0 ? [`  ${a[0].slice(0, 200)}${a[0].length > 200 ? "…" : ""}`, `  … (${start} línea${start === 1 ? "" : "s"} igual${start === 1 ? "" : "es"} al inicio)`] : [];
  const removed = a.slice(start, endA + 1).slice(0, DIFF_LINES).map((line) => `- ${line.slice(0, 240)}${line.length > 240 ? "…" : ""}`);
  const added = b.slice(start, endB + 1).slice(0, DIFF_LINES).map((line) => `+ ${line.slice(0, 240)}${line.length > 240 ? "…" : ""}`);
  const omitted: string[] = [];
  if (endA + 1 - start > DIFF_LINES) omitted.push(`- … ${endA + 1 - start - DIFF_LINES} líneas quitadas más`);
  if (endB + 1 - start > DIFF_LINES) omitted.push(`+ … ${endB + 1 - start - DIFF_LINES} líneas añadidas más`);
  const suffix = endA < a.length - 1 || endB < b.length - 1 ? [`  … (${a.length - 1 - endA} línea${a.length - 1 - endA === 1 ? "" : "s"} igual${a.length - 1 - endA === 1 ? "" : "es"} al final)`] : [];
  const body = [...prefix, ...removed, ...added, ...omitted, ...suffix].join("\n");
  return body.length > DIFF_LIMIT ? `${body.slice(0, DIFF_LIMIT - 1)}…` : body;
}

function refSummary(refs: { mediaId: string; role: string; assetId?: string; label?: string; scope?: string }[]): string[] {
  return refs.slice(0, 24).map((ref) => `${ref.role}:${ref.mediaId}${ref.assetId ? `@${ref.assetId}` : ref.label ? `:${ref.label}` : ""}`);
}

function traceHash(trace: PromptTrace): string {
  return hash({ sources: trace.sources, references: trace.references });
}

/** Deterministic status/reference changes between two prompt provenance traces. */
export function diffPromptTraces(before: PromptTrace, after: PromptTrace): { beforeHash: string; afterHash: string; changed: boolean; changes: string[] } {
  const beforeHash = traceHash(before);
  const afterHash = traceHash(after);
  if (beforeHash === afterHash) return { beforeHash, afterHash, changed: false, changes: [] };
  const changes: string[] = [];
  const left = new Map(before.sources.map((source) => [source.key, source]));
  const right = new Map(after.sources.map((source) => [source.key, source]));
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const a = left.get(key);
    const b = right.get(key);
    if (!a) {
      changes.push(`+ ${key} (${b!.status})`);
      continue;
    }
    if (!b) {
      changes.push(`- ${key} (${a.status})`);
      continue;
    }
    if (a.status !== b.status) changes.push(`${key}: ${a.status} → ${b.status}`);
    else if (stableStringify(a.value) !== stableStringify(b.value)) changes.push(`${key}: valor distinto`);
  }
  const refA = before.references.map((ref) => `${ref.tag}:${ref.mediaId}:${ref.origin}`);
  const refB = after.references.map((ref) => `${ref.tag}:${ref.mediaId}:${ref.origin}`);
  if (stableStringify(refA) !== stableStringify(refB)) changes.push(`referencias: ${refA.length} → ${refB.length} (${refA.join(", ") || "ninguna"} → ${refB.join(", ") || "ninguna"})`);
  return { beforeHash, afterHash, changed: true, changes: changes.slice(0, 16).map((line) => (line.length > 240 ? `${line.slice(0, 240)}…` : line)) };
}

type CompiledAttempt =
  | {
      ok: true;
      key: string;
      prompt: string;
      issues: ReturnType<typeof compileShotImage>["issues"];
      refs: { mediaId: string; role: string; assetId?: string; label?: string; scope: string }[];
      refAudios: string[];
      refVideos: string[];
      startFrame?: string;
      trace: PromptTrace;
    }
  | { ok: false; error: string };

const assetMap = (assets: Asset[]) => Object.fromEntries(assets.map((asset) => [asset.id, asset]));

function compileAt(project: Project, assets: Asset[], shot: Shot, slot: PromptSlot): CompiledAttempt {
  try {
    const ctx = buildContext(project, assets, shot);
    const compiled = slot === "set" ? compileShotSetImage(ctx) : slot === "keyframe" ? compileShotImage(ctx) : slot === "endframe" ? compileShotEndImage(ctx) : compileShotVideo(ctx);
    const key = stableStringify({
      prompt: compiled.prompt,
      refs: compiled.refs.map((ref) => ({ mediaId: ref.mediaId, role: ref.role, assetId: ref.assetId, scope: ref.scope, label: ref.label })),
      startFrame: compiled.startFrame ?? null,
      audios: compiled.refAudios,
      videos: compiled.refVideos,
      issues: compiled.issues.map((issue) => ({ rule: issue.rule, severity: issue.severity, message: issue.message, source: issue.source })),
      trace: compiled.trace.sources.map((source) => ({ key: source.key, status: source.status, value: source.value })),
    });
    return {
      ok: true,
      key,
      prompt: compiled.prompt,
      issues: compiled.issues,
      refs: compiled.refs.map((ref) => ({ mediaId: ref.mediaId, role: ref.role, assetId: ref.assetId, label: ref.label, scope: ref.scope })),
      refAudios: compiled.refAudios,
      refVideos: compiled.refVideos,
      ...(compiled.startFrame ? { startFrame: compiled.startFrame } : {}),
      trace: compiled.trace,
    };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

function generationIdsFor(shot: Shot, slot: PromptSlot): Generation[] {
  const list =
    slot === "set"
      ? [shot.set, shot.setCandidate, ...(shot.setVersions ?? [])]
      : slot === "keyframe"
        ? [shot.keyframe, shot.keyframeCandidate, ...shot.keyframeVersions]
        : slot === "endframe"
          ? [shot.endKeyframe, shot.endKeyframeCandidate, ...(shot.endKeyframeVersions ?? [])]
          : [shot.video, shot.videoCandidate, ...shot.videoVersions];
  const seen = new Set<string>();
  return list.filter((generation): generation is Generation => {
    if (!generation?.id || seen.has(generation.id)) return false;
    seen.add(generation.id);
    return true;
  });
}

const slotLabel: Record<PromptSlot, string> = { set: "decorado", keyframe: "fotograma", endframe: "fotograma final", video: "vídeo" };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Advisory checks for edits to assets and loose resources. They run even when
 * no compiled prompt changed yet, so a name or age written into future prompt
 * material is visible before it reaches a model.
 */
export function editTimeChecks(
  before: WorkspaceState,
  after: WorkspaceState,
  changes: ActionEntityDiff[],
  existing: ActionCheck[],
): ActionCheck[] {
  const out: ActionCheck[] = [];
  const seen = new Set(existing.map((check) => `${check.rule}|${check.message}`));
  const add = (check: ActionCheck) => {
    const key = `${check.rule}|${check.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(check);
  };
  const names = [...new Set([...before.library.assets, ...after.library.assets].map((asset) => asset.name.trim()).filter((name) => name.length > 1))];
  const source = "edición de asset o recurso (sin esperar a compilar un prompt)";
  const ageRe = /\b\d{1,2}[- ]?(years?[- ]old|yo)\b|\bin (his|her|their) (twenties|thirties|forties|fifties)\b/i;
  const esRe = /\b(que|del|los|las|una|unos|unas|está|están|para|pero|muy|sobre|entre|hacia|desde|mientras|también|cuando|donde|sus|hay|sin|con|por|como)\b/gi;
  const inspect = (entityLabel: string, path: string, value: unknown) => {
    if (value === undefined) return;
    const text = Array.isArray(value) ? value.filter((item) => typeof item === "string").join("\n") : typeof value === "string" ? value : "";
    if (!text.trim()) return;
    for (const name of names) {
      if (new RegExp(`\\b${escapeRe(name)}\\b`, "i").test(text)) {
        add({
          rule: "no-names",
          severity: "error",
          message: `${entityLabel} · ${path}: el nombre «${name}» aparece en texto que irá al modelo. Usa el apodo visual (handle).`,
          source,
        });
      }
    }
    const age = ageRe.exec(text);
    ageRe.lastIndex = 0;
    if (age) add({ rule: "age-blind", severity: "warning", message: `${entityLabel} · ${path}: las edades no se escriben; describe lo visible (piel, pelo, complexión).`, source, match: age[0] });
    const spanish = text.match(esRe) ?? [];
    if (spanish.length >= 3 || (spanish.length >= 1 && /[ñ¿¡]|[áéíóú]\w/i.test(text))) {
      add({
        rule: "english-text",
        severity: "warning",
        message: `${entityLabel} · ${path}: hay texto en español en datos que van al modelo. Tradúcelo al inglés (el diálogo sí conserva su idioma).`,
        source,
        match: spanish.slice(0, 3).join(" "),
      });
    }
  };
  for (const change of changes) {
    if (change.scope !== "asset" && change.scope !== "resource") continue;
    for (const field of change.fields) {
      if (change.scope === "asset" && ["name", "slug", "id"].includes(field.path)) continue;
      if (change.scope === "resource" && ["name", "slug", "id", "file", "type"].includes(field.path)) continue;
      inspect(change.label, field.path, field.after);
    }
  }
  return out;
}

export interface ImpactAnalysis {
  impact: ActionImpact;
  checks: ActionCheck[];
  promptChanges: ActionPromptChange[];
}

const SPATIAL_SHOT_FIELDS = ["blocking", "spatialGuidance", "cameraViewId", "cameraAzimuth", "view", "lightState", "assetIds"] as const;

function summarizeScene(scene: SpatialScene, label: string): ActionSpatialSceneSummary {
  const primitives = scene.geometry ?? [];
  const declaredPrimitives = primitives.filter((entry) => entry.provenance === "manual" || entry.provenance === "reconstructed").length;
  const estimatedPrimitives = primitives.filter((entry) => entry.provenance === "estimated").length;
  const unobservedPrimitives = primitives.filter((entry) => entry.provenance === "unobserved").length;
  const unobserved = unobservedPrimitives + (scene.unobserved?.length ?? 0);
  const provenance: ActionSpatialSceneSummary["provenance"] =
    declaredPrimitives && !estimatedPrimitives && !unobserved
      ? "declared"
      : estimatedPrimitives && !declaredPrimitives && !unobserved
        ? "estimated"
        : declaredPrimitives || estimatedPrimitives || unobserved
          ? "mixed"
          : "none";
  const confidenceValues = new Set((primitives.length ? primitives : scene.anchors ?? []).map((entry) => entry.confidence ?? (primitives.length ? "unknown" : "unverified")));
  const confidence: ActionSpatialSceneSummary["confidence"] =
    confidenceValues.size === 0
      ? "unknown"
      : confidenceValues.size > 1
        ? "mixed"
        : (([...confidenceValues][0] as ActionSpatialSceneSummary["confidence"]) ?? "unknown");
  const warnings: string[] = [];
  if (estimatedPrimitives && !declaredPrimitives) warnings.push("Geometría estimada (proxy): no es una reconstrucción verificada.");
  if (estimatedPrimitives && declaredPrimitives) warnings.push("Mezcla geometría declarada y estimada: solo la declarada es manual.");
  if (scene.unobserved?.length || unobservedPrimitives) warnings.push("Hay zonas no observadas: no se presentan como verdad física.");
  if (!primitives.length) warnings.push(scene.anchors?.length ? "Solo anclas: sin geometría para colisión, escala u oclusión." : "Sin anclas ni geometría: el plano no verifica nada.");
  return { assetId: scene.assetId, label, provenance, confidence, declaredPrimitives, estimatedPrimitives, unobserved, warnings };
}

function guidanceSnapshot(project: Project, shot: Shot, assets: Map<string, Asset>) {
  const status = guidanceStatus(project, shot, Object.fromEntries(assets), { aspect: project.settings.aspect });
  const value: ActionSpatialGuidanceEffect["status"] = status.fresh
    ? "fresh"
    : status.reason === "off"
      ? "off"
      : status.reason ?? "missing";
  return { status: value, resourceId: status.fresh?.id, reason: status.fresh ? undefined : status.reason };
}

/**
 * Spatial dependencies are reported even when no compiled prompt changed:
 * provenance/confidence of edited geometry, which shots depend on it and
 * whether optional guidance stays fresh, goes stale or is switched off.
 */
function analyzeSpatialImpact(
  before: WorkspaceState,
  after: WorkspaceState,
  projectsBefore: Project[],
  spatialAffected: Set<string>,
): { spatial?: ActionSpatialImpact; guidanceEffects: ActionSpatialGuidanceEffect[] } {
  const beforeAssets = new Map(before.library.assets.map((asset) => [asset.id, asset]));
  const afterAssets = new Map(after.library.assets.map((asset) => [asset.id, asset]));
  const assetName = (id: string) => afterAssets.get(id)?.name ?? beforeAssets.get(id)?.name ?? id;

  const beforeScenes = new Map((before.project.spatialScenes ?? []).map((scene) => [scene.assetId, scene]));
  const afterScenes = new Map((after.project.spatialScenes ?? []).map((scene) => [scene.assetId, scene]));
  const changedSceneAssets = new Set<string>();
  const scenes: ActionSpatialSceneSummary[] = [];
  for (const id of new Set([...beforeScenes.keys(), ...afterScenes.keys()])) {
    const b = beforeScenes.get(id);
    const a = afterScenes.get(id);
    if (b && a && stableStringify(b) === stableStringify(a)) continue;
    changedSceneAssets.add(id);
    const scene = a ?? b!;
    scenes.push(summarizeScene(scene, assetName(id)));
  }

  const guidance: ActionSpatialGuidanceEffect[] = [];
  const seen = new Set<string>();
  const projects = new Map(projectsBefore.map((project) => [project.id, project]));
  projects.set(before.project.id, before.project);

  for (const projectBefore of projects.values()) {
    const projectAfter = projectBefore.id === before.project.id ? after.project : projectBefore;
    const touched =
      projectBefore.id === before.project.id &&
      (changedSceneAssets.size > 0 ||
        spatialAffected.size > 0 ||
        stableStringify(projectBefore.settings?.aspect) !== stableStringify(projectAfter.settings?.aspect) ||
        stableStringify(projectBefore.bible?.geography) !== stableStringify(projectAfter.bible?.geography) ||
        stableStringify(projectBefore.bible?.lightStates) !== stableStringify(projectAfter.bible?.lightStates));
    if (!touched) continue;
    for (const shotBefore of projectBefore.shots) {
      const shotAfter = projectAfter.shots.find((shot) => shot.id === shotBefore.id) ?? shotBefore;
      const explicitShotSpatialChange = SPATIAL_SHOT_FIELDS.some((field) => stableStringify(shotBefore[field]) !== stableStringify(shotAfter[field]));
      const sceneDependency = shotAfter.assetIds.some((id) => changedSceneAssets.has(id));
      const statusChangedRelevant = projectBefore.id === before.project.id && (spatialAffected.has(shotAfter.id) || explicitShotSpatialChange || sceneDependency);
      const left = guidanceSnapshot(projectBefore, shotBefore, beforeAssets);
      const right = guidanceSnapshot(projectAfter, shotAfter, afterAssets);
      const changed = left.status !== right.status || left.resourceId !== right.resourceId;
      if (!changed && !statusChangedRelevant) continue;
      if (!changed && left.status === "no-location" && right.status === "no-location" && !explicitShotSpatialChange) continue;
      const key = `${projectBefore.id}|${shotAfter.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      guidance.push({
        projectId: projectBefore.id,
        shotId: shotAfter.id,
        status: right.status,
        previousStatus: left.status,
        ...(right.resourceId ? { resourceId: right.resourceId } : {}),
        ...(right.reason ? { reason: right.reason } : {}),
      });
    }
  }

  if (!scenes.length && !guidance.length && !spatialAffected.size) return { guidanceEffects: [] };
  const affectedShotIds = new Set([...spatialAffected, ...guidance.filter((entry) => entry.projectId === before.project.id).map((entry) => entry.shotId)]);
  const parts: string[] = [];
  if (scenes.length) parts.push(`${scenes.length} plano${scenes.length === 1 ? "" : "s"} espacial${scenes.length === 1 ? "" : "es"} afectado${scenes.length === 1 ? "" : "s"}`);
  const statusChanges = guidance.filter((entry) => entry.previousStatus !== entry.status);
  if (statusChanges.length) parts.push(`${statusChanges.length} guía${statusChanges.length === 1 ? "" : "s"} espacial${statusChanges.length === 1 ? "" : "es"} cambian de estado`);
  return {
    spatial: {
      scenes,
      guidance,
      affectedShotIds: [...affectedShotIds],
      ...(parts.length ? { summary: parts.join(" · ") } : {}),
    },
    guidanceEffects: guidance,
  };
}

/**
 * Compare the actual compiled prompts and references before/after the proposed
 * change. This covers other projects for shared library assets and never
 * regenerates or approves media.
 */
export function analyzeImpact(
  before: WorkspaceState,
  after: WorkspaceState,
  projectsBefore: Project[],
  changes: ActionEntityDiff[] = [],
): ImpactAnalysis {
  const changedShotIds = new Set<string>();
  const changedAssetIds = new Set<string>();
  for (const slot of after.project.shots) {
    const prior = before.project.shots.find((shot) => shot.id === slot.id);
    if (!prior || !stableStringify(prior) || stableStringify(prior) !== stableStringify(slot)) changedShotIds.add(slot.id);
  }
  const beforeAssets = new Map(before.library.assets.map((asset) => [asset.id, asset]));
  const afterAssets = new Map(after.library.assets.map((asset) => [asset.id, asset]));
  for (const id of new Set([...beforeAssets.keys(), ...afterAssets.keys()])) {
    if (stableStringify(beforeAssets.get(id)) !== stableStringify(afterAssets.get(id))) changedAssetIds.add(id);
  }

  const current = before.project;
  const projectTouched =
    stableStringify({ ...current, shots: [] }) !== stableStringify({ ...after.project, shots: [] }) ||
    changedShotIds.size > 0;

  const all = new Map(projectsBefore.map((project) => [project.id, project]));
  all.set(before.project.id, before.project);
  if (!all.has(before.project.id)) all.set(before.project.id, before.project);
  const candidates = [...all.values()].filter((project) => {
    if (project.id === before.project.id && projectTouched) return true;
    return project.shots.some((shot) => shot.assetIds.some((id) => changedAssetIds.has(id)));
  });

  const promptChanges: ActionPromptChange[] = [];
  const affectedShotIds = new Set<string>();
  const affectedProjectIds = new Set<string>();
  const staleGenerations: ActionStaleGeneration[] = [];
  const seenStale = new Set<string>();
  const checks: ActionCheck[] = [];
  const seenChecks = new Set<string>();
  const seenStaleShot = new Set<string>();

  for (const projectBefore of candidates) {
    const projectAfter = projectBefore.id === before.project.id ? after.project : projectBefore;
    let projectAffected = false;
    for (const shotBefore of projectBefore.shots) {
      const shotAfter = projectAfter.shots.find((shot) => shot.id === shotBefore.id) ?? shotBefore;
      for (const slot of ["set", "keyframe", "video"] as PromptSlot[]) {
        const left = compileAt(projectBefore, before.library.assets, shotBefore, slot);
        const right = compileAt(projectAfter, after.library.assets, shotAfter, slot);
        const changed = !left.ok || !right.ok ? left.ok !== right.ok || (!left.ok && !right.ok && left.error !== right.error) : left.key !== right.key;
        if (!changed) continue;
        projectAffected = true;
        affectedShotIds.add(shotBefore.id);
        const leftRefs = left.ok ? refSummary(left.refs) : [];
        const rightRefs = right.ok ? refSummary(right.refs) : [];
        const refsChanged = stableStringify(leftRefs) !== stableStringify(rightRefs);
        const refMediaA = left.ok ? stableStringify([left.refAudios, left.refVideos, left.startFrame ?? null]) : "";
        const refMediaB = right.ok ? stableStringify([right.refAudios, right.refVideos, right.startFrame ?? null]) : "";
        const traceDiff = left.ok && right.ok ? diffPromptTraces(left.trace, right.trace) : undefined;
        promptChanges.push({
          projectId: projectBefore.id,
          shotId: shotBefore.id,
          slot,
          changed: true,
          beforeHash: left.ok ? hash(left.key) : hash(left.error),
          afterHash: right.ok ? hash(right.key) : hash(right.error),
          ...(left.ok ? { beforeChars: left.prompt.length, beforeExcerpt: excerpt(left.prompt) } : {}),
          ...(right.ok ? { afterChars: right.prompt.length, afterExcerpt: excerpt(right.prompt) } : {}),
          ...(left.ok && right.ok ? { diff: boundedPromptDiff(left.prompt, right.prompt) } : {}),
          ...(left.ok || right.ok ? { beforeRefs: leftRefs, afterRefs: rightRefs, refsChanged: refsChanged || refMediaA !== refMediaB } : {}),
          ...(traceDiff
            ? {
                beforeTraceHash: traceDiff.beforeHash,
                afterTraceHash: traceDiff.afterHash,
                traceChanged: traceDiff.changed,
                ...(traceDiff.changes.length ? { traceChanges: traceDiff.changes } : {}),
              }
            : {}),
          ...(!right.ok ? { error: right.error } : {}),
        });
        if (right.ok) {
          for (const issue of right.issues) {
            const key = [projectBefore.id, shotBefore.id, issue.rule, issue.severity, issue.message].join("|");
            if (seenChecks.has(key)) continue;
            seenChecks.add(key);
            checks.push({
              rule: issue.rule,
              severity: issue.severity,
              message: issue.message,
              source: issue.source,
              shotId: shotBefore.id,
            });
          }
        } else {
          const key = [projectBefore.id, shotBefore.id, slot, "compile-error"].join("|");
          if (!seenChecks.has(key)) {
            seenChecks.add(key);
            checks.push({ rule: "compile-error", severity: "error", message: `No se pudo compilar el ${slotLabel[slot]}: ${right.error}`, shotId: shotBefore.id });
          }
        }

        const shotKey = `${projectBefore.id}|${shotBefore.id}|${slot}`;
        if (!seenStaleShot.has(shotKey)) {
          seenStaleShot.add(shotKey);
          for (const generation of generationIdsFor(shotAfter, slot)) {
            if (generation.status !== "done" || !generation.mediaId) continue;
            const beforeState = shotFreshness(projectBefore, assetMap(before.library.assets), shotBefore, slot, generation);
            const afterState = shotFreshness(projectAfter, assetMap(after.library.assets), shotAfter, slot, generation);
            if (beforeState === afterState) continue;
            if (beforeState === "current" && afterState !== "current") {
              const key = `${shotBefore.id}|${generation.id}`;
              if (!seenStale.has(key)) {
                seenStale.add(key);
                staleGenerations.push({ shotId: shotBefore.id, generationId: generation.id, slot, status: "stale" });
              }
            } else if (beforeState === "unknown" && (afterState === "stale" || afterState === "current")) {
              const key = `${shotBefore.id}|${generation.id}`;
              if (!seenStale.has(key)) {
                seenStale.add(key);
                staleGenerations.push({ shotId: shotBefore.id, generationId: generation.id, slot, status: "unknown" });
              }
            }
          }
        }
      }
    }
    if (projectAffected || (projectBefore.id === before.project.id && projectTouched)) {
      affectedProjectIds.add(projectBefore.id);
    }
  }

  // A shared asset can be touched without changing a compiled prompt (e.g. an
  // unused tag). Still tell the user which other projects reference it.
  for (const project of all.values()) {
    if (project.id === before.project.id) continue;
    if (project.shots.some((shot) => shot.assetIds.some((id) => changedAssetIds.has(id))) || project.assetIds.some((id) => changedAssetIds.has(id))) {
      affectedProjectIds.add(project.id);
    }
  }

  const affectedProjects = [...affectedProjectIds]
    .map((id) => ({ id, name: all.get(id)?.name ?? id }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const spatialAffected = new Set<string>();
  for (const shot of after.project.shots) {
    const prior = before.project.shots.find((entry) => entry.id === shot.id);
    if (!prior || SPATIAL_SHOT_FIELDS.some((field) => stableStringify(prior[field]) !== stableStringify(shot[field]))) spatialAffected.add(shot.id);
  }
  const beforeSceneHashes = new Map((before.project.spatialScenes ?? []).map((scene) => [scene.assetId, stableStringify(scene)]));
  const sceneChangedAssets = new Set<string>();
  for (const scene of after.project.spatialScenes ?? []) {
    if (beforeSceneHashes.get(scene.assetId) !== stableStringify(scene)) sceneChangedAssets.add(scene.assetId);
  }
  for (const assetId of beforeSceneHashes.keys()) if (!(after.project.spatialScenes ?? []).some((scene) => scene.assetId === assetId)) sceneChangedAssets.add(assetId);
  const globalSpatialChange =
    stableStringify(before.project.settings?.aspect) !== stableStringify(after.project.settings?.aspect) ||
    stableStringify(before.project.bible?.geography) !== stableStringify(after.project.bible?.geography) ||
    stableStringify(before.project.bible?.lightStates) !== stableStringify(after.project.bible?.lightStates);
  const locationChangedAssets = new Set(
    [...changedAssetIds].filter((id) => (afterAssets.get(id) ?? beforeAssets.get(id))?.kind === "location"),
  );
  if (sceneChangedAssets.size || locationChangedAssets.size || globalSpatialChange) {
    for (const shot of after.project.shots) {
      if (shot.assetIds.some((id) => sceneChangedAssets.has(id) || locationChangedAssets.has(id))) spatialAffected.add(shot.id);
      else if (globalSpatialChange && shot.assetIds.some((id) => (afterAssets.get(id) ?? beforeAssets.get(id))?.kind === "location")) spatialAffected.add(shot.id);
    }
  }
  const { spatial } = analyzeSpatialImpact(before, after, projectsBefore, spatialAffected);
  const promptAffectedShotIds = new Set(affectedShotIds);
  for (const id of spatial?.affectedShotIds ?? []) affectedShotIds.add(id);
  if (spatial?.affectedShotIds.length) {
    affectedProjectIds.add(before.project.id);
  }

  const summaryParts: string[] = [];
  summaryParts.push(promptAffectedShotIds.size ? `${promptAffectedShotIds.size} plano${promptAffectedShotIds.size === 1 ? "" : "s"} con prompt o referencias afectados` : "Sin prompts afectados");
  if (affectedShotIds.size > promptAffectedShotIds.size) summaryParts.push(`${affectedShotIds.size - promptAffectedShotIds.size} plano${affectedShotIds.size - promptAffectedShotIds.size === 1 ? "" : "s"} afectado${affectedShotIds.size - promptAffectedShotIds.size === 1 ? "" : "s"} solo en puesta en escena espacial`);
  const refsTouched = promptChanges.filter((change) => change.refsChanged).length;
  if (refsTouched) summaryParts.push(`${refsTouched} referencia${refsTouched === 1 ? "" : "s"} cambian`);
  if (staleGenerations.length) summaryParts.push(`${staleGenerations.length} resultado${staleGenerations.length === 1 ? "" : "s"} quedarían desactualizados`);
  if (affectedProjects.length > 1) summaryParts.push(`${affectedProjects.length} proyectos afectados`);
  if (spatial?.scenes.length) summaryParts.push(`${spatial.scenes.length} plano${spatial.scenes.length === 1 ? "" : "es"} espacial${spatial.scenes.length === 1 ? "" : "es"} ${spatial.scenes.length === 1 ? "cambia" : "cambian"}`);
  const guidanceStatusChanges = spatial?.guidance.filter((entry) => entry.previousStatus !== entry.status).length ?? 0;
  if (guidanceStatusChanges) summaryParts.push(`${guidanceStatusChanges} guía${guidanceStatusChanges === 1 ? "" : "s"} espacial${guidanceStatusChanges === 1 ? "" : "es"} cambian de estado`);
  const becameStale = spatial?.guidance.filter((entry) => entry.previousStatus === "fresh" && entry.status !== "fresh").length ?? 0;
  if (becameStale) summaryParts.push(`${becameStale} guía${becameStale === 1 ? "" : "s"} al día quedaría${becameStale === 1 ? "" : "n"} sin adjuntar`);

  const editChecks = editTimeChecks(before, after, changes, checks);
  if (editChecks.length) checks.push(...editChecks);

  const impact: ActionImpact = {
    affectedShotIds: [...affectedShotIds],
    affectedProjectIds: [...affectedProjectIds],
    affectedProjects,
    promptChanges,
    staleGenerations,
    ...(spatial ? { spatial } : {}),
    summary: summaryParts.join(" · "),
  };
  return { impact, checks, promptChanges };
}
