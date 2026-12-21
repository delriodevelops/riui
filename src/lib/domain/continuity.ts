import type { Asset, Project, Shot } from "./types";

export const STATE_FIELDS = ["condition", "holder", "location", "container", "presence", "appearance", "placement"] as const;
export type StateField = (typeof STATE_FIELDS)[number];
export type StateBeat = "before" | "during" | "after";

export interface StateEvent {
  entityId: string;
  /** One-based cut number within the clip. Omitted events apply to the clip. */
  cut?: number;
  beat: StateBeat;
  field: StateField;
  expected?: string | null;
  next: string | null;
  evidence: string;
}

export type EntityState = Partial<Record<StateField, string | null>>;
type Snapshot = Record<string, EntityState>;

/** Compare only explicit axis marks at adjacent cuts, never a camera distance. */
export function cutPositionGaps(previous: Shot, current: Shot, assets: Record<string, Asset>, project?: Project) {
  if (current.resetContinuity) return [];
  const places = (s: Shot) => s.assetIds.filter(id => assets[id]?.kind === "location");
  const from = places(previous);
  const to = places(current);
  if (from.length && to.length && !from.some(id => to.includes(id))) return [];
  const mark = (value: string) => {
    const matches = [...value.matchAll(/\b([XY])\s*[=≈]\s*(-?\d+(?:[.,]\d+)?)/gi)];
    if (matches.length !== 1) return;
    return { axis: matches[0][1].toUpperCase(), meters: Number(matches[0][2].replace(",", ".")) };
  };
  const prior = project ? continuityAt(project, previous, assets).after : {};
  const opening = project ? continuityAt(project, current, assets).before : {};
  return current.assetIds.flatMap((id) => {
    if (assets[id]?.kind !== "character") return [];
    const end = mark(prior[id]?.placement ?? previous.endStates?.[id] ?? "");
    const start = mark(opening[id]?.placement ?? current.propStates[id] ?? "");
    if (!end || !start || end.axis !== start.axis || Math.abs(end.meters - start.meters) <= 1) return [];
    return [{ id, axis: end.axis, from: end.meters, to: start.meters }];
  });
}

export interface ContinuityConflict {
  shotId: string;
  cut?: number;
  entityId: string;
  field: StateField;
  evidence: string;
  reason: "unknown-entity" | "invalid-value" | "unconfirmed-precondition" | "conflicting-precondition" | "invalid-cut";
}

const BEATS = ["before", "during", "after"] as const;

/** Narrative order is Project.shots. Montage order and camera visibility are independent. */
export function continuityAt(project: Project, shot: Shot, assets: Record<string, Asset>) {
  const members = new Set([...project.assetIds, ...project.shots.flatMap((entry) => entry.assetIds)]);
  const conflicts: ContinuityConflict[] = [];
  const cutChanges: StateEvent[] = [];
  let state: Snapshot = {};
  const sequence = project.shots.some((entry) => entry.id === shot.id) ? project.shots : [shot];
  const apply = (entry: Shot, beat: StateBeat, cut?: number) => {
    for (const event of entry.stateEvents ?? []) {
      if (event.beat !== beat || event.cut !== cut) continue;
      const issue = { shotId: entry.id, cut, entityId: event.entityId, field: event.field, evidence: event.evidence };
      if (!members.has(event.entityId) || !assets[event.entityId]) {
        conflicts.push({ ...issue, reason: "unknown-entity" });
        continue;
      }
      const valid = (value: string | null) => {
        if (event.field === "placement") return ["prop", "character"].includes(assets[event.entityId].kind) && (value === null || !!value.trim());
        if (event.field === "appearance") return value === null || !!project.visualVariants?.some((variant) => variant.id === value && variant.assetId === event.entityId);
        if (event.field === "holder") return value === null || (members.has(value) && assets[value]?.kind === "character");
        if (event.field === "location") return value !== null && members.has(value) && assets[value]?.kind === "location";
        if (event.field === "container") return assets[event.entityId].kind === "prop" && (value === null || (value !== event.entityId && members.has(value) && assets[value]?.kind === "prop"));
        if (event.field === "presence") return value === "present" || value === "absent";
        return !!value?.trim();
      };
      if (!valid(event.next) || (event.expected !== undefined && !valid(event.expected))) {
        conflicts.push({ ...issue, reason: "invalid-value" });
        continue;
      }
      const previous = state[event.entityId]?.[event.field];
      if (event.expected !== undefined && event.expected !== previous) {
        conflicts.push({ ...issue, reason: previous === undefined ? "unconfirmed-precondition" : "conflicting-precondition" });
        continue;
      }
      state = { ...state, [event.entityId]: { ...state[event.entityId], [event.field]: event.next } };
      if (entry.id === shot.id && cut !== undefined && previous !== event.next) cutChanges.push(event);
    }
  };

  let before: Snapshot = {};
  let during: Snapshot = {};
  let site: string | undefined;
  for (const saved of sequence) {
    const entry = saved.id === shot.id ? shot : saved;
    if (entry.resetContinuity) state = {};
    const location = entry.assetIds.find(id => assets[id]?.kind === "location");
    if (location && site && location !== site) {
      // Physical supports belong to the site. Identity and condition travel with the object.
      state = Object.fromEntries(Object.entries(state).map(([id, { placement: _, ...persistent }]) => [id, persistent]));
    }
    if (location) site = location;
    for (const event of entry.stateEvents ?? []) {
      if (event.cut === undefined || (Number.isInteger(event.cut) && event.cut >= 1 && event.cut <= (entry.cuts?.length ?? 0))) continue;
      conflicts.push({ shotId: entry.id, cut: event.cut, entityId: event.entityId, field: event.field, evidence: event.evidence, reason: "invalid-cut" });
    }
    apply(entry, "before");
    if (entry.cuts?.length) apply(entry, "before", 1);
    before = state;
    for (const beat of ["during", "after"] as const) {
      if (entry.cuts?.length) apply(entry, beat, 1);
      if (beat === "during") during = state;
    }
    for (let cut = 2; cut <= (entry.cuts?.length ?? 0); cut++)
      for (const beat of BEATS) apply(entry, beat, cut);
    apply(entry, "during");
    if (!entry.stateEvents?.some(event => event.cut !== undefined && event.cut <= (entry.cuts?.length ?? 0))) during = state;
    apply(entry, "after");
    if (entry.id === shot.id) break;
  }
  return { before, during, after: state, conflicts, cutChanges };
}

/** Prose that says an entity is off-screen; never inherited into a shot where it is in frame. */
const ABSENT_STATE = /\b(?:not in (?:this|the) (?:shot|frame)|out of (?:frame|crop)|off[- ]?(?:screen|frame)|unseen|not visible|outside (?:the )?(?:crop|frame)|below (?:the )?(?:frame|bottom edge)|above (?:the )?top (?:frame )?edge)\b/i;
/** Prose tied to the previous shot's camera or framing; meaningless in the next shot. */
const CAMERA_RELATIVE_STATE = /\b(?:from camera|frame-left|frame-right|screen-left|screen-right|cent(?:re|er)[- ](?:left|right)|in (?:this|the) (?:shot|frame)|foreground|background|soft[- ]focus|in focus|back view|front view|profile|three-quarter|close-up|below (?:the )?(?:frame|bottom edge)|above (?:the )?(?:top )?(?:frame|edge))\b/i;

/** Legacy descriptions carry forward within a location without interpreting their prose. */
export function carryLegacyStates(project: Project, shot: Shot, assets: Record<string, Asset> = {}): Shot {
  const index = project.shots.findIndex((entry) => entry.id === shot.id);
  if (index < 1 || shot.resetContinuity) return shot;
  const locations = (entry: Shot) => entry.assetIds.filter((id) => assets[id]?.kind === "location");
  const target = locations(shot);
  const present = new Set(shot.assetIds);
  // Only what this shot can show, plus absent characters, needs a state.
  const scope = new Set([...shot.assetIds, ...project.assetIds.filter((id) => assets[id]?.kind === "character")]);
  const inherited: Record<string, string> = {};
  for (const previous of project.shots.slice(0, index).reverse()) {
    const origin = locations(previous);
    if (target.length && origin.length && !origin.some((id) => target.includes(id))) break;
    // The last known state is where the previous shot ended; legacy and draft shots often only
    // carry their opening place, which is still the last thing known about a present entity.
    for (const id of new Set([...Object.keys(previous.endStates ?? {}), ...Object.keys(previous.propStates ?? {})])) {
      const ended = previous.endStates?.[id]?.trim() || "";
      const opened = present.has(id) ? previous.propStates?.[id]?.trim() || "" : "";
      const value = ended || opened;
      if (!scope.has(id) || !value || inherited[id]) continue;
      // An absent character's opening prose belongs to that shot, and camera-relative prose
      // belongs to the previous camera: neither is a starting place for the next shot.
      if (!ended && !present.has(id)) continue;
      if (present.has(id) && ABSENT_STATE.test(value)) continue;
      if (CAMERA_RELATIVE_STATE.test(value)) continue;
      inherited[id] = value;
    }
    if (previous.resetContinuity) break;
  }
  for (const [id, value] of Object.entries(shot.propStates)) {
    if (value.trim() || !(id in inherited)) inherited[id] = value;
  }
  return { ...shot, propStates: inherited };
}
