import type { Library, Project } from "./types";
import type {
  ActionEntityDiff,
  ActionFieldDiff,
  ActionPatch,
  ActionPatchSlot,
} from "./assistant-actions";

export interface WorkspaceState {
  project: Project;
  library: Library;
}

const PROJECT_ORDER = "shots";
const ASSET_ORDER = "assets";
const PROJECT_SLOT_KEYS = new Set([
  "name",
  "script",
  "bible",
  "assetIds",
  "resources",
  "lastIntake",
  "visualVariants",
  "spatialViews",
  "spatialScenes",
  "settings",
  "edit",
]);

/** Deterministic JSON used for equality, fingerprints and evidence. */
export function stableStringify(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.keys(v as Record<string, unknown>).sort().map((key) => [key, sort((v as Record<string, unknown>)[key])]));
    }
    return v;
  };
  return JSON.stringify(sort(value));
}

export const sameValue = (a: unknown, b: unknown) => stableStringify(a) === stableStringify(b);

function idsOf<T extends { id: string }>(items: T[]): string[] {
  return items.map((item) => item.id);
}

/** Slots changed between two simulated states. */
export function computePatch(before: WorkspaceState, after: WorkspaceState): ActionPatch {
  const slots: ActionPatchSlot[] = [];
  const bp = before.project as unknown as Record<string, unknown>;
  const ap = after.project as unknown as Record<string, unknown>;

  for (const key of PROJECT_SLOT_KEYS) {
    const hasBefore = Object.hasOwn(bp, key);
    const hasAfter = Object.hasOwn(ap, key);
    if (hasBefore !== hasAfter || !sameValue(bp[key], ap[key])) {
      slots.push({ scope: "project", key, before: bp[key], after: ap[key], beforeExists: hasBefore, afterExists: hasAfter });
    }
  }

  const bShots = new Map(before.project.shots.map((shot) => [shot.id, shot]));
  const aShots = new Map(after.project.shots.map((shot) => [shot.id, shot]));
  for (const id of new Set([...bShots.keys(), ...aShots.keys()])) {
    const b = bShots.get(id);
    const a = aShots.get(id);
    if (!b || !a || !sameValue(b, a)) {
      slots.push({ scope: "shot", key: id, before: b, after: a, beforeExists: !!b, afterExists: !!a });
    }
  }
  const bOrder = idsOf(before.project.shots);
  const aOrder = idsOf(after.project.shots);
  if (!sameValue(bOrder, aOrder)) {
    slots.push({ scope: "shots-order", key: PROJECT_ORDER, before: bOrder, after: aOrder, beforeExists: true, afterExists: true });
  }

  const bAssets = new Map(before.library.assets.map((asset) => [asset.id, asset]));
  const aAssets = new Map(after.library.assets.map((asset) => [asset.id, asset]));
  for (const id of new Set([...bAssets.keys(), ...aAssets.keys()])) {
    const b = bAssets.get(id);
    const a = aAssets.get(id);
    if (!b || !a || !sameValue(b, a)) {
      slots.push({ scope: "asset", key: id, before: b, after: a, beforeExists: !!b, afterExists: !!a });
    }
  }
  const bAssetOrder = idsOf(before.library.assets);
  const aAssetOrder = idsOf(after.library.assets);
  if (!sameValue(bAssetOrder, aAssetOrder)) {
    slots.push({ scope: "assets-order", key: ASSET_ORDER, before: bAssetOrder, after: aAssetOrder, beforeExists: true, afterExists: true });
  }
  return { slots };
}

export class ActionPatchConflict extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ActionPatchConflict";
  }
}

/** The current value of one named workspace slot. */
export function readSlot(state: WorkspaceState, slot: Pick<ActionPatchSlot, "scope" | "key">): { exists: boolean; value?: unknown } {
  if (slot.scope === "project") {
    const p = state.project as unknown as Record<string, unknown>;
    return Object.hasOwn(p, slot.key ?? "") ? { exists: true, value: p[slot.key ?? ""] } : { exists: false };
  }
  if (slot.scope === "shot") {
    const shot = state.project.shots.find((item) => item.id === slot.key);
    return shot ? { exists: true, value: shot } : { exists: false };
  }
  if (slot.scope === "shots-order") return { exists: true, value: state.project.shots.map((shot) => shot.id) };
  if (slot.scope === "asset") {
    const asset = state.library.assets.find((item) => item.id === slot.key);
    return asset ? { exists: true, value: asset } : { exists: false };
  }
  if (slot.scope === "assets-order") return { exists: true, value: state.library.assets.map((asset) => asset.id) };
  return { exists: false };
}

/** Why an apply/undo cannot proceed because the data moved since the preview. */
export function checkPreconditions(state: WorkspaceState, patch: ActionPatch): { path: string; expected?: unknown; actual?: unknown }[] {
  const mismatches: { path: string; expected?: unknown; actual?: unknown }[] = [];
  for (const slot of patch.slots) {
    const current = readSlot(state, slot);
    if (slot.scope === "shots-order" || slot.scope === "assets-order") {
      // Order is derived: only compare when the explicit set of ids also matches.
      if (current.exists !== slot.beforeExists || !sameValue(current.value, slot.before)) {
        mismatches.push({ path: slot.scope, expected: slot.before, actual: current.value });
      }
      continue;
    }
    if (current.exists !== slot.beforeExists || (slot.beforeExists && !sameValue(current.value, slot.before))) {
      mismatches.push({
        path: slot.scope === "project" ? `project.${slot.key}` : `${slot.scope}.${slot.key}`,
        expected: slot.before,
        actual: current.value,
      });
    }
  }
  return mismatches;
}

/** Read the live workspace back and compare it with the values the plan promised. */
export function verifyPatchState(state: WorkspaceState, patch: ActionPatch): { path: string; expected?: unknown; actual?: unknown }[] {
  const mismatches: { path: string; expected?: unknown; actual?: unknown }[] = [];
  for (const slot of patch.slots) {
    const current = readSlot(state, slot);
    if (current.exists !== slot.afterExists || (slot.afterExists && !sameValue(current.value, slot.after))) {
      mismatches.push({
        path: slot.scope === "project" ? `project.${slot.key}` : `${slot.scope}.${slot.key}`,
        expected: slot.after,
        actual: current.value,
      });
    }
  }
  return mismatches;
}

/** Slots whose live value is the one this action wrote. Used before an undo. */
export function matchesAfter(state: WorkspaceState, patch: ActionPatch): boolean {
  return verifyPatchState(state, patch).length === 0;
}

function setByOrder<T extends { id: string }>(items: T[], order: string[], label: string): T[] {
  const map = new Map(items.map((item) => [item.id, item]));
  const ordered = order.map((id) => map.get(id)).filter((item): item is T => !!item);
  if (ordered.length !== items.length) throw new ActionPatchConflict(`${label}: el orden contiene entidades que ya no existen.`);
  return ordered;
}

/** Apply the named before/after slots to a live workspace. */
export function applyPatch(state: WorkspaceState, patch: ActionPatch, direction: "after" | "before" = "after"): void {
  const project = state.project as unknown as Record<string, unknown>;
  for (const slot of patch.slots) {
    if (slot.scope === "shots-order" || slot.scope === "assets-order") continue;
    const exists = direction === "after" ? slot.afterExists : slot.beforeExists;
    const value = direction === "after" ? slot.after : slot.before;
    if (slot.scope === "project") {
      if (!slot.key) continue;
      if (exists) project[slot.key] = structuredClone(value);
      else delete project[slot.key];
    } else if (slot.scope === "shot") {
      const index = state.project.shots.findIndex((item) => item.id === slot.key);
      if (exists) {
        const next = structuredClone(value) as (typeof state.project.shots)[number];
        if (index >= 0) state.project.shots[index] = next;
        else state.project.shots.push(next);
      } else if (index >= 0) {
        state.project.shots.splice(index, 1);
      }
    } else if (slot.scope === "asset") {
      const index = state.library.assets.findIndex((item) => item.id === slot.key);
      if (exists) {
        const next = structuredClone(value) as (typeof state.library.assets)[number];
        if (index >= 0) state.library.assets[index] = next;
        else state.library.assets.push(next);
      } else if (index >= 0) {
        state.library.assets.splice(index, 1);
      }
    }
  }
  for (const slot of patch.slots) {
    if (slot.scope === "shots-order") {
      const order = (direction === "after" ? slot.after : slot.before) as string[];
      state.project.shots = setByOrder(state.project.shots, order, "Planos");
    }
    if (slot.scope === "assets-order") {
      const order = (direction === "after" ? slot.after : slot.before) as string[];
      state.library.assets = setByOrder(state.library.assets, order, "Assets");
    }
  }
}

const LABELS: Record<string, string> = {
  name: "Nombre",
  script: "Guion",
  bible: "Biblia",
  logline: "Logline",
  look: "Look",
  light: "Luz",
  lightStates: "Estados de luz",
  geography: "Mapa del lugar",
  rules: "Reglas",
  forbidden: "Prohibiciones",
  assetIds: "Assets del plano",
  title: "Título",
  size: "Tamaño de plano",
  description: "Descripción",
  action: "Acción",
  camera: "Cámara",
  lens: "Lente",
  duration: "Duración",
  view: "Vista",
  lightState: "Estado de luz",
  cuts: "Planos del clip",
  useEndFrame: "Usar fotograma final",
  fromKeyframe: "Animar desde fotograma",
  endAction: "Acción del fotograma final",
  chainFromPrevious: "Encadenar del plano anterior",
  stateEvents: "Cambios de estado",
  stillBeat: "Instante del fotograma",
  stillAction: "Acción del fotograma",
  propStates: "Dónde está cada cosa",
  dialogue: "Diálogo",
  notes: "Notas",
  endStates: "Dónde acaba cada cosa",
  editOf: "Edición de otro plano",
  approved: "Aprobación",
  handle: "Apodo visual",
  locks: "Bloqueos",
  scale: "Escala",
  refs: "Referencias",
  voice: "Voz",
  dentalReference: "Referencia dental",
  tags: "Etiquetas",
  slug: "Mención",
  role: "Rol",
  mediaId: "Archivo",
  design: "Diseño de voz",
  sample: "Frase de muestra",
  voiceId: "Id de voz",
  clipMediaId: "Clip de voz",
  videoMediaId: "Vídeo de voz",
  sheetVideoMediaId: "Hoja de voz",
  settings: "Ajustes del proyecto",
  visualVariants: "Variantes visuales",
  spatialViews: "Vistas espaciales",
  spatialScenes: "Planos espaciales",
  resources: "Recursos",
  note: "Nota",
  file: "Archivo",
  id: "Id",
  visible: "Visible",
  blocking: "Bloqueo y cámara",
  spatialGuidance: "Guía espacial",
  cameraViewId: "Vista de cámara",
  cameraAzimuth: "Acimut de cámara",
  axisSide: "Lado del eje",
  axisReason: "Motivo del eje",
  provenance: "Procedencia",
  confidence: "Confianza",
  anchors: "Anclas",
  geometry: "Geometría",
  subjects: "Sujetos",
  cameras: "Cámaras",
  lightingStates: "Estados de luz espaciales",
  unobserved: "Zonas no observadas",
  coordinateSystem: "Sistema de coordenadas",
  provider: "Proveedor espacial",
  before: "Bloqueo inicial",
  after: "Bloqueo final",
  path: "Trayectoria de cámara",
  cameraId: "Cámara virtual",
  positionM: "Posición (m)",
  targetM: "Objetivo (m)",
  focalLengthMm: "Distancia focal (mm)",
  sensorWidthMm: "Sensor (mm)",
  rollDeg: "Inclinación (°)",
  anchorId: "Ancla",
  yawDeg: "Orientación (°)",
  facing: "Mirada",
  pose: "Postura",
  lookAt: "Mira a",
  shape: "Forma",
  dimensionsM: "Dimensiones (m)",
  centerM: "Centro (m)",
  sizeM: "Tamaño (m)",
  rotationYDeg: "Rotación (°)",
  mode: "Modo",
  resourceId: "Recurso de guía",
  label: "Etiqueta",
  timed: "Con tiempo",
};

const labelFor = (key: string) => LABELS[key] ?? key;
const meaningful = (v: unknown) =>
  !(v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && v.length === 0) || (typeof v === "object" && !Array.isArray(v) && Object.keys(v as object).length === 0));

/** Field-level diff for the interface. Arrays are shown as one value. */
export function fieldDiffs(before: unknown, after: unknown, prefix = "", skip: ((key: string, value: unknown) => boolean) = () => false): ActionFieldDiff[] {
  const out: ActionFieldDiff[] = [];
  const isPlain = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
  if (isPlain(before) && isPlain(after)) {
    const b = before as Record<string, unknown>;
    const a = after as Record<string, unknown>;
    for (const key of new Set([...Object.keys(b), ...Object.keys(a)])) {
      if (skip(key, a[key] ?? b[key])) continue;
      if (!Object.hasOwn(b, key) && meaningful(a[key])) {
        out.push({ path: prefix ? `${prefix}.${key}` : key, label: labelFor(key), change: "added", after: a[key] });
      } else if (!Object.hasOwn(a, key) && meaningful(b[key])) {
        out.push({ path: prefix ? `${prefix}.${key}` : key, label: labelFor(key), change: "removed", before: b[key] });
      } else if (!sameValue(b[key], a[key])) {
        out.push(...fieldDiffs(b[key], a[key], prefix ? `${prefix}.${key}` : key, skip));
      }
    }
    return out;
  }
  if (!sameValue(before, after)) {
    if (before === undefined) out.push({ path: prefix, label: labelFor(prefix.split(".").pop() ?? "valor"), change: "added", after });
    else if (after === undefined) out.push({ path: prefix, label: labelFor(prefix.split(".").pop() ?? "valor"), change: "removed", before });
    else out.push({ path: prefix, label: labelFor(prefix.split(".").pop() ?? "valor"), change: "changed", before, after });
  }
  return out;
}

function mapById<T extends { id: string }>(items: T[] | undefined): Map<string, T> {
  return new Map((items ?? []).map((item) => [item.id, item]));
}

const skipMeta = (key: string) => key === "id" || key === "createdAt" || key === "updatedAt" || key === "assistantActions";

/** Readable before/after description for the action card. */
export function describeChanges(before: WorkspaceState, after: WorkspaceState): ActionEntityDiff[] {
  const changes: ActionEntityDiff[] = [];
  const bp = before.project;
  const ap = after.project;

  if (bp.script !== ap.script) {
    changes.push({ scope: "script", label: "Guion", operation: "update", fields: [{ path: "script", label: "Guion", change: "changed", before: bp.script, after: ap.script }] });
  }
  if (!sameValue(bp.bible, ap.bible)) {
    changes.push({ scope: "bible", label: "Biblia", operation: "update", fields: fieldDiffs(bp.bible, ap.bible) });
  }
  for (const key of ["name", "assetIds", "lastIntake", "visualVariants", "spatialViews", "settings", "edit"] as const) {
    if (!sameValue((bp as unknown as Record<string, unknown>)[key], (ap as unknown as Record<string, unknown>)[key])) {
      changes.push({
        scope: "project",
        label: key === "name" ? "Proyecto" : key === "assetIds" ? "Assets del proyecto" : labelFor(key),
        operation: "update",
        fields: fieldDiffs((bp as unknown as Record<string, unknown>)[key], (ap as unknown as Record<string, unknown>)[key], key),
      });
    }
  }

  const bRes = mapById(bp.resources);
  const aRes = mapById(ap.resources);
  for (const id of new Set([...bRes.keys(), ...aRes.keys()])) {
    const b = bRes.get(id);
    const a = aRes.get(id);
    if (b && a && sameValue(b, a)) continue;
    const operation = !b ? "create" : !a ? "delete" : "update";
    changes.push({
      scope: "resource",
      entityId: id,
      label: `Recurso «${(a ?? b)!.name}»`,
      operation,
      fields: fieldDiffs(b ?? {}, a ?? {}, "", skipMeta),
    });
  }

  const sceneId = (scene: { assetId: string }) => scene.assetId;
  const bScenes = new Map<string, NonNullable<typeof bp.spatialScenes>[number]>((bp.spatialScenes ?? []).map((scene) => [sceneId(scene), scene]));
  const aScenes = new Map<string, NonNullable<typeof ap.spatialScenes>[number]>((ap.spatialScenes ?? []).map((scene) => [sceneId(scene), scene]));
  const locationName = (assetId: string) =>
    after.library.assets.find((asset) => asset.id === assetId)?.name ??
    before.library.assets.find((asset) => asset.id === assetId)?.name ??
    assetId;
  for (const id of new Set([...bScenes.keys(), ...aScenes.keys()])) {
    const b = bScenes.get(id);
    const a = aScenes.get(id);
    if (b && a && sameValue(b, a)) continue;
    const operation = !b ? "create" : !a ? "delete" : "update";
    changes.push({
      scope: "spatial",
      entityId: id,
      label: `Plano espacial de «${locationName(id)}»`,
      operation,
      fields: fieldDiffs(b ?? {}, a ?? {}, "", (key, value) => skipMeta(key) || (!!b === false && !meaningful(value)) || (!!a === false && !meaningful(value))),
    });
  }

  const bShots = mapById(bp.shots);
  const aShots = mapById(ap.shots);
  for (const id of new Set([...bShots.keys(), ...aShots.keys()])) {
    const b = bShots.get(id);
    const a = aShots.get(id);
    if (b && a && sameValue(b, a)) continue;
    const operation = !b ? "create" : !a ? "delete" : "update";
    changes.push({
      scope: "shot",
      entityId: id,
      label: `Plano «${(a ?? b)!.title}»`,
      operation,
      fields: fieldDiffs(b ?? {}, a ?? {}, "", (key, value) => skipMeta(key) || (!!b === false && !meaningful(value)) || (!!a === false && !meaningful(value))),
    });
  }
  if (!sameValue(idsOf(bp.shots), idsOf(ap.shots))) {
    const names = (ids: string[], map: Map<string, { title: string }>) => ids.map((id) => map.get(id)?.title ?? id);
    const beforeOrder = names(idsOf(bp.shots), bShots);
    const afterOrder = names(idsOf(ap.shots), aShots);
    changes.push({ scope: "order", label: "Orden de planos", operation: "move", fields: [{ path: "shots", label: "Orden", change: "moved", before: beforeOrder, after: afterOrder }] });
  }

  const bAssets = mapById(before.library.assets);
  const aAssets = mapById(after.library.assets);
  for (const id of new Set([...bAssets.keys(), ...aAssets.keys()])) {
    const b = bAssets.get(id);
    const a = aAssets.get(id);
    if (b && a && sameValue(b, a)) continue;
    const operation = !b ? "create" : !a ? "delete" : "update";
    changes.push({
      scope: "asset",
      entityId: id,
      label: `Asset «${(a ?? b)!.name}»`,
      operation,
      fields: fieldDiffs(b ?? {}, a ?? {}, "", (key, value) => skipMeta(key) || (!!b === false && !meaningful(value)) || (!!a === false && !meaningful(value))),
    });
  }
  return changes;
}

/** Changes to copy fields that are prompt-bound; used by the risk classifier. */
export function changedFieldCount(changes: ActionEntityDiff[]): number {
  return changes.filter((change) => change.scope !== "order").reduce((count, change) => count + change.fields.length, 0);
}

/** Existing display helpers because the UI shows the same labels. */
export const fieldLabel = labelFor;
