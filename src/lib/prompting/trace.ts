import { setObjects } from "@/lib/domain/set-objects";
import type { Asset, Bible, Project, Shot } from "@/lib/domain/types";
import { findMentions, resolveSlug } from "@/lib/domain/mentions";
import { resolveLocationView } from "@/lib/domain/spatial";
import { variantFor } from "@/lib/domain/variants";
import type { EntityState } from "@/lib/domain/continuity";
import type { ImageModel, VideoModel } from "@/lib/providers/catalog";
import type { PromptContext, RefSlot } from "./context";
import type { Issue } from "./lint";
import { lightFor, lightIsFixed, lightStateOf } from "./light";
import { isGazeRule, isSideRule } from "./video";

/**
 * Deterministic provenance manifest for a compiled prompt.
 *
 * The compilers stay untouched: the trace is derived from the same resolved
 * context and branch each compiler took, never by matching text in the prompt.
 * Every field is recorded with the role it played in this particular compile:
 *
 * - "used": contributed to the prompt, references, start frame, audio or video.
 * - "fallback": contributed only because a preferred input was empty or unknown.
 * - "advisory": did not shape the prompt; it only fed linter checks / issues.
 * - "unused": present in the input but not consumed by this compile path.
 *
 * `references` is the flat list of everything attached, in the order the
 * provider receives it: @image1..N, the start frame, @audio1..N, @video1..N.
 * `promptHash` is FNV-1a 64-bit over UTF-16 code units of the exact prompt, so
 * browser preview and server compile can compare notes without Node's crypto.
 */

export const TRACE_SCHEMA = 1;
export const TRACE_HASH = "fnv1a64";

export type TraceTarget = "keyframe" | "endframe" | "set" | "repair" | "video";
export type TraceStatus = "used" | "fallback" | "advisory" | "unused";
export type TraceArtifact = "prompt" | "references" | "start-frame" | "audio" | "video" | "issues";
export type TraceSourceKind =
  | "shot"
  | "asset"
  | "bible"
  | "continuity"
  | "dialogue"
  | "mention"
  | "repair"
  | "project"
  | "spatial";

/** Raw text, IDs or concise summaries. Arrays keep repeated items (rules, refs) addressable. */
export type TraceValue = string | number | boolean | string[] | null;

export interface TraceSource {
  /** Stable identity of the entry within the trace, e.g. "asset:a_elena.description". */
  key: string;
  kind: TraceSourceKind;
  /** Shot id, asset id, dialogue index, mention slug, spatial view id... when applicable. */
  id?: string;
  /** Field path inside the entity: "action", "description", "rules[2]", "before.condition"... */
  field: string;
  value: TraceValue;
  status: TraceStatus;
  /** Outputs this input shaped. Absent for "unused" entries. */
  affects?: TraceArtifact[];
  /** Why it is unused/fallback, or how the compiler transformed it. */
  note?: string;
}

export type TraceReferenceKind = "image" | "start-frame" | "end-frame" | "audio" | "video";
export type TraceReferenceOrigin =
  | "asset"
  | "edit-base"
  | "set"
  | "mention"
  | "keyframe"
  | "dialogue"
  | "voice"
  | "voice-sheet";

export interface TraceReference {
  /** "@image1"…"@imageN" for compiled.refs, "start-frame", "@audio1"…, "@video1"…. */
  tag: string;
  kind: TraceReferenceKind;
  mediaId: string;
  /** RefRole for image refs; "start-frame", "audio" or "voice" for the rest. */
  role: string;
  assetId?: string;
  /** What the reference governs / what it must not govern. */
  scope: string;
  origin: TraceReferenceOrigin;
  /** Mention label ("@slug") or human hint for the slot. */
  label?: string;
}

export interface PromptTrace {
  schema: number;
  kind: "image" | "video";
  model: string;
  skill: string;
  target: TraceTarget;
  shotId: string;
  /** FNV-1a 64-bit of the exact prompt: "fnv1a64:<16 hex>". Pure JS, browser-safe. */
  promptHash: string;
  sources: TraceSource[];
  references: TraceReference[];
  /** Copy of the issues on Compiled, so the trace can be inspected on its own. */
  issues: Issue[];
}

/** What the compile functions hand to the trace builder after compiling. */
export interface CompileTraceInput {
  kind: "image" | "video";
  model: string;
  skill: string;
  target: TraceTarget;
  imageModel?: ImageModel;
  videoModel?: VideoModel;
  /** Context received by the public compile function (pre-resolution). */
  original: PromptContext;
  /** Effective context the compiler read (mentions resolved, continuity/variants applied). */
  ctx: PromptContext;
  prompt: string;
  refs: RefSlot[];
  startFrame?: string;
  endFrame?: string;
  refAudios: string[];
  refVideos: string[];
  issues: Issue[];
}

/** FNV-1a 64-bit over UTF-16 code units. Deterministic in browsers and Node; no dependencies. */
export function hashPrompt(prompt: string): string {
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < prompt.length; i++) {
    hash ^= BigInt(prompt.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return `${TRACE_HASH}:${hash.toString(16).padStart(16, "0")}`;
}

export type { Issue };

interface AddOptions {
  affects?: TraceArtifact[];
  note?: string;
}

type Add = (
  kind: TraceSourceKind,
  id: string | undefined,
  field: string,
  value: TraceValue,
  status: TraceStatus,
  options?: AddOptions,
) => void;

const STATUS_RANK: Record<TraceStatus, number> = { unused: 0, advisory: 1, fallback: 2, used: 3 };

/** Stable, collision-free key for a source entry. */
function sourceKey(kind: TraceSourceKind, id: string | undefined, field: string): string {
  switch (kind) {
    case "bible":
      return `bible.${field}`;
    case "project":
      return `project.${field}`;
    case "repair":
      return `repair.${field}`;
    case "mention":
      return `mention:${id}`;
    case "spatial":
      return `spatial:${id}`;
    case "dialogue":
      return `dialogue[${id}].${field}`;
    case "continuity":
      return id ? `continuity:${id}.${field}` : `continuity.${field}`;
    default:
      return `${kind}:${id ?? ""}.${field}`;
  }
}

function traceCollector(): { add: Add; list: () => TraceSource[] } {
  const entries = new Map<string, TraceSource>();
  const order: string[] = [];
  const add: Add = (kind, id, field, value, status, options = {}) => {
    const key = sourceKey(kind, id, field);
    const next: TraceSource = {
      key,
      kind,
      ...(id !== undefined ? { id } : {}),
      field,
      value,
      status,
      ...(options.affects?.length ? { affects: [...new Set(options.affects)] } : {}),
      ...(options.note ? { note: options.note } : {}),
    };
    const previous = entries.get(key);
    if (!previous) {
      entries.set(key, next);
      order.push(key);
      return;
    }
    const affects = [...new Set([...(previous.affects ?? []), ...(next.affects ?? [])])];
    const winner = STATUS_RANK[next.status] >= STATUS_RANK[previous.status] ? next : previous;
    const merged: TraceSource = {
      ...winner,
      affects,
      note: winner.note ?? previous.note ?? next.note,
    };
    if (!affects.length) delete merged.affects;
    entries.set(key, merged);
  };
  return { add, list: () => order.map((key) => entries.get(key)!) };
}

const promptArt = (extra: TraceArtifact[] = []): TraceArtifact[] => ["prompt", ...extra];

const cleanList = (values: string[] | undefined): string[] => (values ?? []).filter((v) => v.trim().length > 0);

function tagsByAsset(refs: RefSlot[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  refs.forEach((ref, i) => {
    if (!ref.assetId) return;
    const tag = `@image${i + 1}`;
    map.set(ref.assetId, [...(map.get(ref.assetId) ?? []), tag]);
  });
  return map;
}

interface AudioRefMeta {
  mediaId: string;
  assetId: string;
  dialogueIndex: number;
}

/** Mirrors speechRefs()'s audio loop: dialogue order, first model.maxRefAudios with audio. */
function audioMetaFor(input: CompileTraceInput): AudioRefMeta[] {
  const max = input.videoModel?.maxRefAudios ?? 0;
  const out: AudioRefMeta[] = [];
  input.original.shot.dialogue.forEach((line, index) => {
    if (line.audioMediaId && out.length < max) out.push({ mediaId: line.audioMediaId, assetId: line.assetId, dialogueIndex: index });
  });
  return out;
}

interface VideoRefMeta {
  mediaId: string;
  assetId: string;
  sheet: boolean;
}

/** Mirrors speechRefs()'s video loop: speakers in dialogue order, voiceSheets gate, voicesheet first. */
function videoMetaFor(input: CompileTraceInput): VideoRefMeta[] {
  const max = input.videoModel?.maxRefVideos ?? 0;
  const out: VideoRefMeta[] = [];
  for (const id of new Set(input.original.shot.dialogue.map((d) => d.assetId))) {
    const voice = input.ctx.assets[id]?.voice;
    const media = voice?.sheetVideoMediaId ?? voice?.videoMediaId;
    if (media && input.original.project.settings.voiceSheets !== false && out.length < max) out.push({ mediaId: media, assetId: id, sheet: !!voice?.sheetVideoMediaId });
  }
  return out;
}

/** All attached references, flat and in provider order: @imageN, start frame, @audioN, @videoN. */
export function referencesFor(input: CompileTraceInput): TraceReference[] {
  const out: TraceReference[] = [];
  input.refs.forEach((ref, i) => {
    const origin: TraceReferenceOrigin =
      ref.role === "edit-base" ? "edit-base" : ref.role === "set" ? "set" : ref.role === "extra" ? "mention" : "asset";
    out.push({
      tag: `@image${i + 1}`,
      kind: "image",
      mediaId: ref.mediaId,
      role: ref.role,
      ...(ref.assetId ? { assetId: ref.assetId } : {}),
      scope: ref.scope,
      origin,
      ...(ref.label ? { label: ref.label } : {}),
    });
  });
  if (input.startFrame) {
    out.push({
      tag: "start-frame",
      kind: "start-frame",
      mediaId: input.startFrame,
      role: "start-frame",
      scope: "the start frame of this take (the shot's keyframe or the previous shot's final frame): the take opens exactly on it — the same people, positions, geography, scale and light; motion only",
      origin: "keyframe",
      label: "start frame",
    });
  }
  if (input.endFrame) {
    out.push({
      tag: "end-frame",
      kind: "end-frame",
      mediaId: input.endFrame,
      role: "end-frame",
      scope: "the final frame of this shot: the take lands exactly on it — same pose, position, framing and light",
      origin: "keyframe",
      label: "end frame",
    });
  }
  const audioMeta = audioMetaFor(input);
  input.refAudios.forEach((mediaId, i) => {
    const meta = audioMeta[i];
    const line = meta ? meta.dialogueIndex + 1 : undefined;
    out.push({
      tag: `@audio${i + 1}`,
      kind: "audio",
      mediaId,
      role: "audio",
      ...(meta?.assetId ? { assetId: meta.assetId } : {}),
      scope: line ? `dialogue line ${line} — that spoken line in that speaker's voice; lip-sync source` : "speech audio reference; lip-sync source",
      origin: "dialogue",
      ...(line ? { label: `dialogue line ${line}` } : {}),
    });
  });
  const videoMeta = videoMetaFor(input);
  input.refVideos.forEach((mediaId, i) => {
    const meta = videoMeta[i];
    const handle = meta ? input.ctx.assets[meta.assetId]?.handle : undefined;
    out.push({
      tag: `@video${i + 1}`,
      kind: "video",
      mediaId,
      role: "voice",
      ...(meta?.assetId ? { assetId: meta.assetId } : {}),
      scope: meta?.sheet
        ? "speaking reference: face, hair, voice, expression and performance — never the outfit"
        : "voice reference: the voice and its delivery only; never the outfit or framing",
      origin: meta?.sheet ? "voice-sheet" : "voice",
      ...(handle ? { label: handle } : {}),
    });
  });
  return out;
}

type StateBeat = "before" | "during" | "after";
const BEATS: StateBeat[] = ["before", "during", "after"];

const SOUND_RULE = /\b(audio|music|sound|diegetic|voice)/i;
const COUNT_RULE = /\b(one|single|exactly|only)\b/i;

function clip(text: string, max = 140): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? one.slice(0, max - 1) + "…" : one;
}

/* ------------------------------ shared recording helpers ------------------------------ */

function assetRefsValue(asset: Asset): string[] {
  return asset.refs.map((ref) => {
    const parts = [`${ref.role} → ${ref.mediaId}`];
    if (ref.view) parts.push(`view ${ref.view}`);
    if (ref.light) parts.push(`light ${ref.light}`);
    if (ref.facePanelOnly) parts.push("face panel only");
    return parts.join(" · ");
  });
}

/**
 * Record which of an asset's reference images were selected. Only the chosen
 * role(s) are attached: a sheet replaces face + outfit, a view/light picks a plate.
 */
function recordAssetRefs(
  add: Add,
  input: CompileTraceInput,
  asset: Asset,
  options: { note?: string; affects?: TraceArtifact[]; status?: TraceStatus } = {},
): void {
  const effective = input.ctx.assets[asset.id] ?? asset;
  if (!effective.refs.length) return;
  const tags = tagsByAsset(input.refs).get(asset.id) ?? [];
  const used = tags.length > 0;
  const status = options.status ?? (used ? "used" : "unused");
  const affects = status === "unused" ? undefined : options.affects ?? (used ? ["references", "prompt"] : undefined);
  add("asset", asset.id, "refs", assetRefsValue(effective), status, {
    affects,
    note: [used ? `attached as ${tags.join(", ")}` : undefined, options.note].filter(Boolean).join("; ") || undefined,
  });
}

/** Record one text-carrying asset field as the compiler saw it (after any variant). */
function recordAssetField(
  add: Add,
  input: CompileTraceInput,
  asset: Asset,
  field: "description" | "handle" | "locks" | "scale",
  status: TraceStatus,
  options: { affects?: TraceArtifact[]; note?: string } = {},
): void {
  const effective = input.ctx.assets[asset.id] ?? asset;
  const raw = input.original.assets[asset.id] ?? asset;
  if (field === "locks" && !effective.locks.length) return;
  if (field === "scale" && !effective.scale) return;
  if (field === "handle" && !effective.handle) return;
  if (field === "description" && !effective.description) return;
  const value: TraceValue =
    field === "description" ? effective.description : field === "handle" ? effective.handle : field === "locks" ? effective.locks : effective.scale!;
  const changed =
    field === "description"
      ? raw.description !== effective.description
      : field === "locks"
        ? JSON.stringify(raw.locks) !== JSON.stringify(effective.locks)
        : field === "handle"
          ? raw.handle !== effective.handle
          : raw.scale !== effective.scale;
  const tagged = (tagsByAsset(input.refs).get(asset.id) ?? []).length > 0;
  const affects =
    status === "unused"
      ? undefined
      : options.affects ?? (field === "handle" && tagged ? ["prompt", "references"] : ["prompt"]);
  add("asset", asset.id, field, value, status, {
    affects,
    note: [changed ? "variant applied by continuity: differs from the base asset" : undefined, options.note].filter(Boolean).join("; ") || undefined,
  });
}

/** Attach the selected set (or explain why it was not used). */
function recordSet(
  add: Add,
  input: CompileTraceInput,
  options: { attached: boolean; reviewIssue: boolean; scope: "image" | "video" | "set" },
): void {
  const shot = input.original.shot;
  const set = shot.set;
  if (!set) return;
  const done = set.status === "done";
  const value = `${set.id} · ${set.status}${set.mediaId ? " · " + set.mediaId : ""}`;
  if (options.attached) {
    add("shot", shot.id, "set", value, "used", {
      affects: ["references", "prompt"],
      note: "attached as the first reference (the approved set); the keyframe adds the cast onto it",
    });
    if (shot.setApproved !== undefined)
      add("shot", shot.id, "setApproved", shot.setApproved, "used", {
        affects: ["references"],
        note: "the set is attached only when setApproved is not false",
      });
    return;
  }
  if (options.reviewIssue && done && shot.setApproved === false) {
    add("shot", shot.id, "set", value, "unused", { note: "the set is done but pending review, so it is not attached" });
    add("shot", shot.id, "setApproved", false, "advisory", {
      affects: ["issues"],
      note: "set-review warning: approve the set before it becomes the keyframe base",
    });
    return;
  }
  add("shot", shot.id, "set", value, "unused", {
    note:
      options.scope === "video"
        ? "video prompts animate from the keyframe; the set is not attached"
        : options.scope === "set"
          ? "the set compiler takes the location plate, not an approved set"
          : "not the base of this compile",
  });
  if (shot.setApproved !== undefined)
    add("shot", shot.id, "setApproved", shot.setApproved, "unused", { note: "review flag only matters when the set is the base" });
}

/** Bible light: base light + the shot's light state, and whether its text / transition / plate match were used. */
function recordLight(
  add: Add,
  input: CompileTraceInput,
  use: { text: boolean; fixed: boolean; match: boolean },
): void {
  const bible = input.original.project.bible;
  const shot = input.ctx.shot;
  const states = bible.lightStates ?? [];
  const selectedName = lightStateOf(bible, shot);
  const wanted = shot.lightState?.trim().toLowerCase();
  const explicitMatch = !!wanted && states.some((state) => state.name.trim().toLowerCase() === wanted);
  const selected = states.find((state) => state.name === selectedName);
  const first = states[0];

  if (bible.light.trim()) {
    const used = use.text;
    add("bible", undefined, "light", bible.light, used ? "used" : "unused", {
      affects: used ? ["prompt"] : undefined,
      note: used
        ? undefined
        : use.match && states.length
          ? "not written as light text here; only light-state names are read for plate matching"
          : "this compile path does not write the bible light",
    });
  }

  if (shot.lightState?.trim()) {
    if (!states.length) {
      if (use.match) add("shot", shot.id, "lightState", shot.lightState, "used", { affects: ["references"], note: "the bible has no lightStates; the value only helps match a location plate's light" });
      else add("shot", shot.id, "lightState", shot.lightState, "unused", { note: "the bible has no lightStates; the value has no effect" });
    } else if (!explicitMatch) {
      add("shot", shot.id, "lightState", shot.lightState, "unused", { note: `unknown state; ${first ? `the first state "${first.name}" is used instead` : "the first state is used instead"}` });
    } else if (use.text || use.fixed || use.match) {
      add("shot", shot.id, "lightState", shot.lightState, "used", {
        affects: use.text ? ["prompt"] : ["references"],
        note: use.text ? undefined : use.match ? "used only to match a location plate's light" : undefined,
      });
    } else {
      add("shot", shot.id, "lightState", shot.lightState, "unused", { note: "this compile path does not use the light state" });
    }
  }

  states.forEach((state, i) => {
    const isSelected = !!selected && state === selected;
    const isFirst = i === 0;
    const notes = [`name "${state.name}"${state.transition ? " · transition" : ""}`];
    let status: TraceStatus = "unused";
    let affects: TraceArtifact[] | undefined;
    if (isSelected && use.text) {
      status = "used";
      affects = ["prompt"];
    } else if (isSelected && (use.fixed || use.match)) {
      status = "used";
      affects = ["references"];
      notes.push("state name/transition used without its light text in the prompt");
    } else if (isFirst && use.match && !isSelected) {
      status = "used";
      affects = ["references"];
      notes.push("first state name used for plate light matching");
    } else if (isSelected) {
      notes.push("light text is not written by this compile path");
    } else {
      notes.push("not the selected state");
    }
    add("bible", undefined, `lightStates[${i}]`, state.light, status, { affects, note: notes.join("; ") });
  });
}

interface BibleUse {
  rules: "none" | "still" | "all" | "count" | ((rule: string, index: number) => { used: boolean; note?: string });
  look: boolean;
  light: { text: boolean; fixed: boolean; match: boolean };
  geography: boolean;
  logline: boolean;
  forbidden: boolean;
}

/** Bible fields: each rule/forbidden item says whether it reached this compile path and why not. */
function recordBible(add: Add, input: CompileTraceInput, use: BibleUse): void {
  const bible = input.original.project.bible;
  const hasContent = (value: string) => value.trim().length > 0;

  bible.rules.forEach((rule, i) => {
    let used = false;
    let note: string | undefined;
    if (typeof use.rules === "function") {
      const result = use.rules(rule, i);
      used = result.used;
      note = result.note;
    } else if (use.rules === "all") used = hasContent(rule);
    else if (use.rules === "still") {
      used = hasContent(rule) && !SOUND_RULE.test(rule);
      if (!used && hasContent(rule)) note = "sound rule omitted from a still prompt";
    } else if (use.rules === "count") {
      used = hasContent(rule) && COUNT_RULE.test(rule);
      if (!used && hasContent(rule)) note = "only one/single/exactly/only rules reach this skill's count block";
    } else if (hasContent(rule)) note = "this compile path does not write bible rules";
    if (!used && !hasContent(rule) && !note) return;
    add("bible", undefined, `rules[${i}]`, rule, used ? "used" : "unused", {
      affects: used ? ["prompt"] : undefined,
      note: used ? note : note,
    });
  });

  if (hasContent(bible.look)) {
    add("bible", undefined, "look", bible.look, use.look ? "used" : "unused", {
      affects: use.look ? ["prompt"] : undefined,
      note: use.look ? undefined : "this compile path uses its own finish/style instead of the bible look",
    });
  }
  recordLight(add, input, use.light);
  if (hasContent(bible.geography)) {
    add("bible", undefined, "geography", bible.geography, use.geography ? "used" : "unused", {
      affects: use.geography ? ["prompt"] : undefined,
      note: use.geography ? undefined : "this compile path does not write the geography",
    });
  }
  if (hasContent(bible.logline)) {
    add("bible", undefined, "logline", bible.logline, use.logline ? "used" : "unused", {
      affects: use.logline ? ["prompt"] : undefined,
      note: use.logline ? undefined : "only the magicut skill writes the logline into its synopsis",
    });
  }
  bible.forbidden.forEach((item, i) => {
    if (!hasContent(item)) return;
    add("bible", undefined, `forbidden[${i}]`, item, use.forbidden ? "used" : "unused", {
      affects: use.forbidden ? ["prompt"] : undefined,
      note: use.forbidden ? undefined : "this compile path does not write the forbidden list",
    });
  });
}

/** Which location plate a shot uses, and the verified spatial view when one is chosen. */
function recordLocationSelection(
  add: Add,
  input: CompileTraceInput,
  locations: Asset[],
  considered: boolean,
  skippedNote: string,
): void {
  const raw = input.original.shot;
  const shotId = input.ctx.shot.id;
  if (!considered) {
    if (raw.view) add("shot", shotId, "view", raw.view, "unused", { note: skippedNote });
    if (raw.cameraViewId) add("shot", shotId, "cameraViewId", raw.cameraViewId, "unused", { note: skippedNote });
    return;
  }
  add("shot", shotId, "view", raw.view || "master", "used", {
    affects: ["references", "prompt"],
    note: raw.view ? undefined : "empty view: master",
  });
  if (raw.cameraViewId)
    add("shot", shotId, "cameraViewId", raw.cameraViewId, "used", {
      affects: ["references"],
      note: "preferred verified spatial view; falls back to the view plate when it does not fit",
    });
  for (const loc of locations) {
    const view = resolveLocationView(input.original.project, input.ctx.shot, loc);
    if (!view.verified) continue;
    add("spatial", view.verified.id, "view", `${view.verified.name} (${view.verified.view}${view.verified.light ? ", light " + view.verified.light : ""})${view.verified.landmarks ? " — landmarks: " + view.verified.landmarks : ""}`, "used", {
      affects: ["references", "prompt"],
      note: `verified spatial view chosen for ${loc.handle || loc.id}`,
    });
    add("project", undefined, "spatialViews", [view.verified.id], "used", {
      affects: ["references", "prompt"],
      note: "verified view selected by view / cameraViewId / lightState",
    });
  }
}

/**
 * @mentions: resolved handles in used text, assets they added to the shot, and
 * the extra references they attached. Mentions in fields this compile does not
 * read are recorded as unused instead of claiming they shaped the prompt.
 */
function recordMentions(
  add: Add,
  input: CompileTraceInput,
  options: { usedTexts: string[]; plate?: boolean; plateLocationId?: string },
): void {
  const raw = input.original.rawShot ?? input.original.shot;
  const cutTexts = (raw.cuts ?? []).flatMap((cut) => [cut.action, cut.camera]);
  const allTexts = [raw.action, raw.notes, raw.camera, raw.stillAction ?? "", ...cutTexts];
  const slugs = [...new Set(allTexts.flatMap((text) => findMentions(text)))];
  if (!slugs.length) return;
  const usedSlugs = new Set(options.usedTexts.flatMap((text) => findMentions(text)));
  const effectiveIds = input.ctx.shot.assetIds;
  for (const slug of slugs) {
    const hit = resolveSlug(slug, input.original.project, input.original.assets);
    const extraIndex = input.refs.findIndex((ref) => ref.role === "extra" && ref.label === `@${slug}`);
    const attached = extraIndex >= 0 ? `@image${extraIndex + 1}` : undefined;
    const inUsedText = usedSlugs.has(slug);
    let value = `@${slug}`;
    let status: TraceStatus = "unused";
    let affects: TraceArtifact[] | undefined;
    let note: string;

    if (!hit) {
      value = `@${slug} → unresolved`;
      if (inUsedText) {
        status = "used";
        affects = ["prompt", "issues"];
        note = "@ stripped and the words sent as plain text; unknown-mention warning";
      } else note = "unresolved, and it only appears in fields this compile does not read";
    } else if (hit.type === "asset") {
      const handle = hit.asset.handle || `the ${hit.asset.kind}`;
      const added = effectiveIds.includes(hit.asset.id) && !raw.assetIds.includes(hit.asset.id);
      value = `@${slug} → ${handle}`;
      if (options.plate) {
        if (added && options.plateLocationId === hit.asset.id) {
          status = "used";
          affects = ["prompt", "references"];
          note = "mention added the location asset the set compiler uses";
        } else if (added || inUsedText) {
          status = "unused";
          note = added
            ? "mention added this asset to the shot, but the set compiler only uses the first location"
            : "the set compiler does not read the mention-bearing fields";
        } else note = "the set compiler does not read the mention-bearing fields";
      } else if (added) {
        status = "used";
        affects = ["prompt", "references"];
        note = `mention added ${hit.asset.id} to the shot${inUsedText ? " and its handle replaced @slug in the text" : ""}`;
      } else if (inUsedText) {
        status = "used";
        affects = ["prompt"];
        note = "the visual handle replaced @slug in the prompt text";
      } else note = "the mention only appears in fields this compile does not read";
    } else if (hit.type === "shot") {
      value = `@${slug} → the earlier frame of this sequence`;
      if (attached) {
        status = "used";
        affects = inUsedText ? ["references", "prompt"] : ["references"];
        note = `earlier shot's keyframe attached as ${attached} (extra reference)`;
      } else if (inUsedText) {
        status = "used";
        affects = ["prompt"];
        note = hit.shot.keyframe?.status === "done" && hit.shot.keyframe.mediaId ? "text resolved to the earlier frame; no extra reference attached" : "the referenced shot has no keyframe media: text only";
      } else note = "the mention only appears in fields this compile does not read";
    } else {
      const what = hit.resource.note.trim();
      value = `@${slug} → ${what ? clip(what, 100) : "the element shown in the extra reference"}`;
      if (attached) {
        status = "used";
        affects = inUsedText ? ["references", "prompt"] : ["references"];
        note = `resource image attached as ${attached} (extra reference)`;
      } else if (inUsedText) {
        status = "used";
        affects = ["prompt"];
        note = hit.resource.type === "image" ? "its note replaced @slug; the image was not attached" : `resource type "${hit.resource.type}" has no image reference: text only`;
      } else note = "the mention only appears in fields this compile does not read";
    }
    add("mention", slug, "resolve", value, status, { affects, note });
  }
}

/** Dialogue and voice references. Stills get an advisory note; videos trace each line and voice slot. */
function recordDialogue(add: Add, input: CompileTraceInput, options: { image: boolean }): void {
  const shot = input.original.shot;
  const dialogue = shot.dialogue;
  const assets = input.ctx.assets;
  const speakers = new Set(dialogue.map((line) => line.assetId));

  if (options.image) {
    dialogue.forEach((line, i) => {
      add("dialogue", String(i), "assetId", line.assetId, "advisory", {
        affects: ["issues"],
        note: "still prompts contain no speech; the linter only checks that the speaker is in the shot",
      });
      if (line.line.trim()) add("dialogue", String(i), "line", line.line, "unused", { note: "still compile: dialogue is not written into an image prompt" });
      if (line.delivery?.trim()) add("dialogue", String(i), "delivery", line.delivery, "unused", { note: "still compile: delivery is not written into an image prompt" });
      if (line.audioMediaId) add("dialogue", String(i), "audioMediaId", line.audioMediaId, "unused", { note: "still compile: no audio reference is attached" });
    });
    for (const id of new Set(shot.assetIds)) {
      const asset = assets[id];
      if (asset?.voice) add("asset", id, "voice", "voice configured", "unused", { note: "voice design and voice references are video-only" });
    }
    return;
  }

  const audioMeta = audioMetaFor(input);
  const videoMeta = videoMetaFor(input);
  const maxAudios = input.videoModel?.maxRefAudios ?? 0;
  const maxVideos = input.videoModel?.maxRefVideos ?? 0;
  const voiceOff = input.original.project.settings.voiceSheets === false;

  dialogue.forEach((line, i) => {
    const audioAttached = !!line.audioMediaId && audioMeta.some((meta) => meta.mediaId === line.audioMediaId);
    const audioIndex = line.audioMediaId ? audioMeta.findIndex((meta) => meta.mediaId === line.audioMediaId) : -1;
    const videoIndex = videoMeta.findIndex((meta) => meta.assetId === line.assetId);
    const affects: TraceArtifact[] = ["prompt"];
    if (audioAttached) affects.push("audio");
    if (videoIndex >= 0 && audioIndex < 0) affects.push("video");
    add("dialogue", String(i), "assetId", line.assetId, "used", {
      affects,
      note: "selects the speaker's tag / voice; also tells the quiet characters apart",
    });
    if (line.line.trim()) add("dialogue", String(i), "line", line.line, "used", { affects: ["prompt"], note: "spoken verbatim inside the quote" });
    if (line.delivery?.trim()) add("dialogue", String(i), "delivery", line.delivery, "used", { affects: ["prompt"], note: "delivery cue after the speaker" });
    if (line.audioMediaId) {
      if (audioAttached)
        add("dialogue", String(i), "audioMediaId", line.audioMediaId, "used", {
          affects: ["prompt", "audio"],
          note: `attached as @audio${audioIndex + 1}; lip-sync source`,
        });
      else
        add("dialogue", String(i), "audioMediaId", line.audioMediaId, "unused", {
          note:
            maxAudios === 0
              ? `not attached: ${input.model} accepts no audio references`
              : `not attached: the model's maxRefAudios (${maxAudios}) is already used by earlier lines`,
        });
    }
  });

  for (const id of speakers) {
    const voice = assets[id]?.voice;
    if (!voice) continue;
    const attachedIndex = videoMeta.findIndex((meta) => meta.assetId === id);
    const sheetAttached = attachedIndex >= 0 && videoMeta[attachedIndex].sheet;
    const plainAttached = attachedIndex >= 0 && !videoMeta[attachedIndex].sheet;
    const sheet = voice.sheetVideoMediaId;
    const plain = voice.videoMediaId;
    if (sheet) {
      if (sheetAttached)
        add("asset", id, "voice.sheetVideoMediaId", sheet, "used", {
          affects: ["prompt", "video"],
          note: `attached as @video${attachedIndex + 1}; the speaking reference replaces the black voice video`,
        });
      else if (voiceOff) add("asset", id, "voice.sheetVideoMediaId", sheet, "unused", { note: "project.settings.voiceSheets is false: no voice video is attached" });
      else if (maxVideos === 0) add("asset", id, "voice.sheetVideoMediaId", sheet, "unused", { note: `not attached: ${input.model} accepts no video references` });
      else add("asset", id, "voice.sheetVideoMediaId", sheet, "unused", { note: `not attached: the model's maxRefVideos (${maxVideos}) is already used by earlier speakers` });
    }
    if (plain) {
      if (plainAttached)
        add("asset", id, "voice.videoMediaId", plain, "used", {
          affects: ["prompt", "video"],
          note: `attached as @video${attachedIndex + 1}; the prompt points to the voice in that video`,
        });
      else if (sheet) add("asset", id, "voice.videoMediaId", plain, "unused", { note: "voice.sheetVideoMediaId takes precedence and replaces the black voice video" });
      else if (voiceOff) add("asset", id, "voice.videoMediaId", plain, "unused", { note: "project.settings.voiceSheets is false: no voice video is attached" });
      else if (maxVideos === 0) add("asset", id, "voice.videoMediaId", plain, "unused", { note: `not attached: ${input.model} accepts no video references` });
      else add("asset", id, "voice.videoMediaId", plain, "unused", { note: `not attached: the model's maxRefVideos (${maxVideos}) is already used by earlier speakers` });
    }
    if (voice.design?.trim()) {
      const designUsed = dialogue.some(
        (line) =>
          line.assetId === id &&
          !(line.audioMediaId && audioMeta.some((meta) => meta.mediaId === line.audioMediaId)) &&
          !sheetAttached &&
          !plainAttached,
      );
      if (designUsed) add("asset", id, "voice.design", voice.design, "used", { affects: ["prompt"], note: "written as the Voice cue for lines without an audio or voice-video reference" });
      else
        add("asset", id, "voice.design", voice.design, "unused", {
          note: sheetAttached || plainAttached ? "the attached voice reference takes precedence over the written design" : "every line by this speaker has an audio reference; the written design is not written",
        });
    }
  }

  for (const id of new Set(shot.assetIds)) {
    const asset = assets[id];
    if (asset?.kind === "character" && asset.voice && !speakers.has(id)) add("asset", id, "voice", "voice configured", "unused", { note: "this character does not speak in this shot; no voice design or video is referenced" });
  }

  const voiceConfigured = [...speakers].some((id) => {
    const voice = assets[id]?.voice;
    return !!(voice?.sheetVideoMediaId || voice?.videoMediaId);
  });
  if (voiceConfigured)
    add("project", undefined, "settings.voiceSheets", input.original.project.settings.voiceSheets !== false, "used", {
      affects: voiceOff ? ["prompt"] : ["prompt", "video"],
      note: "gates @videoN voice references",
    });
}

interface StatePiece {
  field: "condition" | "holder" | "location" | "container" | "presence";
  value: TraceValue;
  piece: string;
  refAssetId?: string;
}

/** Same text the compilers derive from a continuity state (index.ts stateText). */
function statePieces(state: EntityState | undefined, assets: Record<string, Asset>): StatePiece[] {
  if (!state) return [];
  const pieces: StatePiece[] = [];
  if (state.condition) pieces.push({ field: "condition", value: state.condition, piece: `Condition: ${state.condition}` });
  if (state.holder === null) pieces.push({ field: "holder", value: null, piece: "Nobody holds it" });
  else if (state.holder && assets[state.holder])
    pieces.push({ field: "holder", value: state.holder, piece: `Held by ${assets[state.holder].handle}`, refAssetId: state.holder });
  if (state.location && assets[state.location])
    pieces.push({ field: "location", value: state.location, piece: `Located at ${assets[state.location].handle}`, refAssetId: state.location });
  if (state.container && assets[state.container])
    pieces.push({ field: "container", value: state.container, piece: `Inside ${assets[state.container].handle}`, refAssetId: state.container });
  if (state.presence === "absent") pieces.push({ field: "presence", value: "absent", piece: "Absent from the scene" });
  return pieces;
}

interface ContinuityUse {
  /** Whether withContinuity() ran (false for the set compiler). */
  applies: boolean;
  video: boolean;
  /** Beat a still reads; videos always read "before" and also merge "after" into endStates. */
  selectedBeat: StateBeat;
  /** Entities whose effective propStates are read by the prompt. */
  propStateReaders: Set<string>;
  /** Entities whose effective endStates are read by the prompt (videos only). */
  endStateReaders: Set<string>;
  conflictsAffectIssues: boolean;
}

/** Continuity states and appearance variants: what was merged into propStates/endStates and whether it was then read. */
function recordContinuity(add: Add, input: CompileTraceInput, use: ContinuityUse): void {
  const continuity = input.ctx.continuity;
  const assets = input.ctx.assets;
  if (!continuity) return;
  const variantBeat: StateBeat = use.video ? "before" : use.selectedBeat;

  for (const id of new Set(input.ctx.shot.assetIds)) {
    for (const beat of BEATS) {
      const state = continuity[beat]?.[id];
      if (!state) continue;
      if (state.placement !== undefined && (beat === variantBeat || (use.video && beat === "after"))) {
        add("continuity", id, `${beat}.placement`, state.placement, "used", {
          affects: ["prompt", "references"], note: "Site occupancy and support relationship at this beat",
        });
      }
      const pieces = statePieces(state, assets);
      for (const piece of pieces) {
        let status: TraceStatus = "unused";
        let note: string;
        if (!use.applies) {
          note = "set compile does not apply continuity states";
        } else if (use.video && beat === "before") {
          status = use.propStateReaders.has(id) ? "used" : "unused";
          note = status === "used" ? `merged as "${piece.piece}"` : `merged into propStates.${id}, but this prompt never reads a state for that entity`;
        } else if (use.video && beat === "during") {
          note = "video compilers use only the before and after beats";
        } else if (use.video && beat === "after") {
          const beforeText = statePieces(continuity.before?.[id], assets).map((p) => p.piece).join(". ");
          const afterText = pieces.map((p) => p.piece).join(". ");
          const merged = !!afterText && afterText !== beforeText;
          status = merged && use.endStateReaders.has(id) ? "used" : "unused";
          note =
            status === "used"
              ? `written as the ending state: "${piece.piece}"`
              : !merged
                ? "same as the opening state: it is not written as an ending"
                : `merged into endStates.${id}, but this prompt never writes an ending for that entity`;
        } else {
          const selected = beat === use.selectedBeat;
          status = selected && use.propStateReaders.has(id) ? "used" : "unused";
          note =
            status === "used"
              ? `merged as "${piece.piece}" (still uses the "${use.selectedBeat}" beat)`
              : selected
                ? `merged into propStates.${id}, but the prompt never reads a state for that entity`
                : `this still uses only the "${use.selectedBeat}" continuity beat`;
        }
        add("continuity", id, `${beat}.${piece.field}`, piece.value, status, {
          affects: status === "used" ? ["prompt"] : undefined,
          note,
        });
        if (status === "used" && piece.refAssetId && assets[piece.refAssetId])
          recordAssetField(add, input, assets[piece.refAssetId], "handle", "used", {
            note: `read inside the continuity state text for ${id}: "${piece.piece}"`,
          });
  }
}

    // Appearance variants are selected from the before state (videos) or the still's selected beat.
    const state = continuity[variantBeat]?.[id];
    const variant = use.applies ? variantFor(input.original.project, id, state) : undefined;
    if (variant && input.original.assets[id]) {
      const hasRef = variant.approved && !!variant.mediaId;
      add("asset", id, "variant", `${variant.id} — ${variant.name} · ${hasRef ? "approved, " + variant.mediaId : "pending reference"}`, "used", {
        affects: hasRef ? ["prompt", "references"] : ["prompt", "issues"],
        note: `appearance from continuity ${variantBeat}: change "${variant.change}"; clothing lines removed from the base description/locks${hasRef ? "; variant reference attached" : "; appearance variant pending: only the description change is used"}`,
      });
      add("continuity", id, `${variantBeat}.appearance`, variant.id, "used", {
        affects: hasRef ? ["prompt", "references"] : ["prompt"],
        note: `selected visual variant "${variant.name}"`,
      });
      add("project", undefined, "visualVariants", [variant.id], "used", {
        affects: ["prompt", "references"],
        note: "variant selected from project.visualVariants",
      });
    } else if (state?.appearance) {
      add("continuity", id, `${variantBeat}.appearance`, state.appearance, "unused", {
        note: use.applies ? `no matching visual variant for ${id} in project.visualVariants` : "set compile does not apply visual variants",
      });
    }
    for (const beat of BEATS) {
      if (beat === variantBeat) continue;
      const appearance = continuity[beat]?.[id]?.appearance;
      if (appearance)
        add("continuity", id, `${beat}.appearance`, appearance, "unused", {
          note: use.video ? "appearance variants are selected from the before state only" : `this compile uses only the "${variantBeat}" continuity beat`,
        });
    }
  }

  const conflicts = continuity.conflicts ?? [];
  if (conflicts.length)
    add(
      "continuity",
      undefined,
      "conflicts",
      conflicts.map((conflict) => `${conflict.entityId}.${conflict.field}: ${conflict.evidence} (${conflict.reason})`),
      use.conflictsAffectIssues ? "advisory" : "unused",
      {
        affects: use.conflictsAffectIssues ? ["issues"] : undefined,
        note: use.conflictsAffectIssues ? "continuity-event warnings" : "set compile does not report continuity conflicts",
      },
    );
}

/* ------------------------------------ image prompts ------------------------------------ */

interface StillActionInfo {
  field: "stillAction" | "cuts[0].action" | "action";
  /** Effective, mention-resolved action text the compiler read (stillCtx). */
  value: string;
  rawValue: string;
}

function stillActionInfo(input: CompileTraceInput): StillActionInfo {
  const raw = input.original.rawShot ?? input.original.shot;
  const resolved = input.original.shot;
  const effective = input.ctx.shot;
  const cuts = raw.cuts?.length ? raw.cuts : null;
  if (raw.stillAction && raw.stillAction.trim())
    return { field: "stillAction", value: effective.action, rawValue: raw.stillAction };
  if (cuts) return { field: "cuts[0].action", value: effective.cuts?.[0]?.action ?? resolved.cuts?.[0]?.action ?? cuts[0].action, rawValue: cuts[0].action };
  return { field: "action", value: effective.action, rawValue: raw.action };
}

/** Record the action source a still used and call out the higher/lower-priority sources it shadowed. */
function recordStillActionSource(
  add: Add,
  raw: Shot,
  info: StillActionInfo,
  status: TraceStatus,
  affects: TraceArtifact[],
  note?: string,
): void {
  add("shot", raw.id, info.field, info.value, status, {
    affects: status === "unused" ? undefined : affects,
    note: [info.rawValue !== info.value ? "mentions resolved in the text" : undefined, note].filter(Boolean).join("; ") || undefined,
  });
  if (status === "unused") return;
  const cuts = raw.cuts?.length ? raw.cuts : null;
  if (info.field !== "stillAction" && raw.stillAction?.trim())
    add("shot", raw.id, "stillAction", raw.stillAction, "unused", { note: "overridden by the first cut" });
  if (info.field !== "action" && raw.action.trim())
    add("shot", raw.id, "action", raw.action, "unused", {
      note: info.field === "stillAction" ? "overridden by shot.stillAction" : "the still opens on the first cut, not the clip action",
    });
  if (info.field !== "cuts[0].action" && cuts?.[0]?.action.trim())
    add("shot", raw.id, "cuts[0].action", cuts[0].action, "unused", {
      note: info.field === "stillAction" ? "overridden by shot.stillAction" : "cut text is not used at this continuity beat",
    });
}

/**
 * A still reads size, camera and lens from the first cut when the clip has
 * cuts (stillCtx → firstCutShot). Record the field that actually reached the
 * prompt and mark the shadowed shot field unused.
 */
function recordStillField(
  add: Add,
  input: CompileTraceInput,
  field: "size" | "camera" | "lens",
  status: TraceStatus = "used",
  note?: string,
): void {
  const raw = input.original.rawShot ?? input.original.shot;
  const resolved = input.original.shot;
  const cuts = raw.cuts?.length ? raw.cuts : null;
  if (!cuts) {
    const value = resolved[field];
    if (value === undefined || value === "") return;
    add("shot", raw.id, field, value, status, { affects: status === "unused" ? undefined : ["prompt"], note });
    return;
  }
  const cut = raw.cuts![0];
  const resolvedCut = resolved.cuts?.[0];
  let value: string | undefined;
  let source: "cut" | "base" = "cut";
  let sourceField = `cuts[0].${field}`;
  if (field === "lens") {
    if (cut.lens !== undefined) value = resolvedCut?.lens ?? cut.lens;
    else if (raw.lens) {
      value = resolved.lens;
      source = "base";
      sourceField = "lens";
    }
  } else value = resolvedCut?.[field] ?? cut[field];
  if (value === undefined || value === "") {
    if (raw[field]) add("shot", raw.id, field, raw[field], "unused", { note: `the still opens on the first cut, whose ${field} is used instead` });
    return;
  }
  add("shot", raw.id, sourceField, value, status, {
    affects: status === "unused" ? undefined : ["prompt"],
    note: [source === "base" ? "first cut has no lens: falls back to the shot's lens" : undefined, note].filter(Boolean).join("; ") || undefined,
  });
  if (raw[field] && sourceField !== field)
    add("shot", raw.id, field, raw[field], "unused", { note: `overridden by the first cut (${sourceField})` });
  if (status === "unused") return;
}

function traceImage(input: CompileTraceInput, add: Add): void {
  const original = input.original;
  const ctx = input.ctx;
  const raw = original.rawShot ?? original.shot;
  const shot = ctx.shot;
  const project = original.project;
  const styleOnly = input.imageModel?.refsField === "style_images";
  const firstRole = input.refs[0]?.role;
  const branch: "plate" | "edit" | "cast" | "still" =
    input.target === "set"
      ? "plate"
      : !styleOnly && firstRole === "edit-base"
        ? "edit"
        : !styleOnly && firstRole === "set"
          ? "cast"
          : "still";
  const cuts = raw.cuts?.length ? raw.cuts : null;
  const assetsInShot = shot.assetIds.map((id) => ctx.assets[id]).filter((asset): asset is Asset => !!asset);
  const chars = assetsInShot.filter((asset) => asset.kind === "character");
  const props = assetsInShot.filter((asset) => asset.kind === "prop");
  const locations = assetsInShot.filter((asset) => asset.kind === "location");
  const absent = project.assetIds
    .map((id) => ctx.assets[id])
    .filter((asset): asset is Asset => !!asset && asset.kind === "character" && !shot.assetIds.includes(asset.id));
  const selectedBeat: StateBeat = raw.stillBeat ?? "before";
  const repair = original.repair;
  const chosenLocation = locations[0];
  const refTags = tagsByAsset(input.refs);

  const addedByMention = shot.assetIds.filter((id) => !raw.assetIds.includes(id));
  add("shot", shot.id, "assetIds", shot.assetIds, "used", {
    affects: ["prompt", "references"],
    note:
      [addedByMention.length ? `mentions added: ${addedByMention.join(", ")}` : undefined, branch === "plate" ? "the set compiler uses only the first location" : undefined]
        .filter(Boolean)
        .join("; ") || undefined,
  });

  /* ---------------- the empty set: compileShotSet ---------------- */
  if (branch === "plate") {
    if (raw.action.trim()) add("shot", shot.id, "action", raw.action, "unused", { note: "the set compiler does not read the shot action" });
    if (raw.stillAction?.trim()) add("shot", shot.id, "stillAction", raw.stillAction, "unused", { note: "the set compiler does not read stillAction" });
    if (raw.description.trim()) add("shot", shot.id, "description", raw.description, "unused", { note: "the empty set is described from the location asset and the bible, not from the shot description" });
    if (raw.notes.trim()) add("shot", shot.id, "notes", raw.notes, "unused", { note: "the set compiler does not write shot notes" });
    if (raw.stillBeat) add("shot", shot.id, "stillBeat", raw.stillBeat, "unused", { note: "the set is one empty instant; stillBeat is not read" });
    add("shot", shot.id, "duration", raw.duration, "unused", { note: "stills have no duration" });
    recordStillField(add, input, "size");
    recordStillField(add, input, "camera");
    recordStillField(add, input, "lens");
    if (raw.editOf) add("shot", shot.id, "editOf", raw.editOf, "unused", { note: "the set compiler does not edit from another shot's keyframe" });
    recordSet(add, input, { attached: false, reviewIssue: false, scope: "set" });
    recordLocationSelection(add, input, chosenLocation ? [chosenLocation] : [], !!chosenLocation, "no location in shot: the set is invented from text");

    const staged = new Set(setObjects(input.ctx).map(a => a.id));
    for (const asset of assetsInShot) {
      if (staged.has(asset.id)) {
        recordAssetField(add, input, asset, "handle", "used");
        recordAssetField(add, input, asset, "scale", "used");
        recordAssetRefs(add, input, asset, { affects: ["references"] });
      } else if (chosenLocation && asset.id === chosenLocation.id) {
        const tags = refTags.get(asset.id) ?? [];
        recordAssetField(add, input, asset, "description", tags.length ? "unused" : "used", {
          note: tags.length
            ? "the attached plate carries the place's look; FIXED PLACE does not repeat the description"
            : "fixed architectural facts in FIXED PLACE — CRITICAL, because the set is built from text",
        });
        if (tags.length && !styleOnly)
          recordAssetField(add, input, asset, "handle", "used", { affects: ["references"], note: "names the plate reference scope" });
        recordAssetField(add, input, asset, "locks", "unused", { note: "location locks are used when generating a location plate, not when rephotographing it for a shot" });
        recordAssetField(add, input, asset, "scale", "used", { note: "real-world location scale written in FIXED PLACE — CRITICAL" });
        recordAssetRefs(add, input, asset, {
          affects: ["references"],
          note: tags.length ? undefined : "no plate for this view/light was attached (missing reference or over budget)",
        });
      } else {
        recordAssetField(add, input, asset, "description", "unused", { note: "the set compiler only uses the first location; other shot assets are ignored" });
        if (asset.refs.length) recordAssetRefs(add, input, asset, { status: "unused", note: "the set compiler only attaches the location plate" });
      }
    }
    for (const [id, value] of Object.entries(shot.propStates)) {
      if (!value?.trim()) continue;
      add("shot", shot.id, `propStates.${id}`, value, staged.has(id) ? "used" : "unused", { note: "only objects staged on the set contribute their positions" });
    }
    for (const [id, value] of Object.entries(shot.endStates ?? {})) {
      if (!value?.trim()) continue;
      add("shot", shot.id, `endStates.${id}`, value, "unused", { note: "stills have no last frame" });
    }
    add("project", undefined, "assetIds", project.assetIds, "unused", { note: "the set compiler does not compute absent characters" });
    recordContinuity(add, input, {
      applies: true,
      video: false,
      selectedBeat,
      propStateReaders: staged,
      endStateReaders: new Set(),
      conflictsAffectIssues: true,
    });
    recordDialogue(add, input, { image: true });
    recordMentions(add, input, { usedTexts: [], plate: true, plateLocationId: chosenLocation?.id });
    recordBible(add, input, {
      rules: "none",
      look: true,
      light: { text: true, fixed: true, match: !!chosenLocation },
      geography: true,
      logline: false,
      forbidden: false,
    });
    return;
  }

  /* ---------------- shot keyframes: compileKeyframe (still / cast / edit) ---------------- */
  const action = stillActionInfo(input);
  const effectiveAction = action.value;
  const mentionTexts: string[] = [];
  const propStateReaders = new Set<string>([...chars.map((c) => c.id), ...props.map((p) => p.id), ...absent.map((a) => a.id)]);
  const locsConsidered = branch !== "cast" && locations.length > 0;
  const notesResolved = (rawValue: string, resolved: string) => (rawValue !== resolved ? "mentions resolved in the text" : undefined);

  recordStillField(add, input, "size");
  if (branch === "cast") {
    recordStillField(add, input, "camera", "unused", "the set-cast prompt uses the set's framing, not the shot camera");
    recordStillField(add, input, "lens", "unused", "the set-cast prompt has no lens line");
  } else if (branch === "edit" && repair) {
    recordStillField(add, input, "camera", "unused", "a repair prompt keeps the base framing: no camera line is added");
    recordStillField(add, input, "lens", "unused", "the edit prompt has no lens line");
  } else if (branch === "edit") {
    recordStillField(add, input, "camera");
    recordStillField(add, input, "lens", "unused", "the edit prompt has no lens line");
  } else {
    recordStillField(add, input, "camera");
    recordStillField(add, input, "lens");
  }
  if (branch !== "cast" && cuts) {
    const cutCamera = cuts[0].camera;
    if (branch === "edit" && repair) {
      /* unused camera recorded by recordStillField above */
    } else if (cutCamera.trim()) mentionTexts.push(cutCamera);
  } else if (branch !== "cast" && raw.camera.trim() && !(branch === "edit" && repair)) {
    mentionTexts.push(raw.camera);
  }

  if (branch === "edit") {
    /* Target / Change / Protected: repair fields win; action / notes / description are fallbacks. */
    const targetRepair = !!repair?.target?.trim();
    const changeRepair = !!repair?.change?.trim();
    const targetUsesAction = !targetRepair && !!effectiveAction.trim();
    const targetUsesDescription = !targetRepair && !effectiveAction.trim() && !!raw.description.trim();
    const changeUsesNotes = !changeRepair && !!raw.notes.trim();
    const changeUsesAction = !changeRepair && !raw.notes.trim() && !!effectiveAction.trim();
    const actionUsed = targetUsesAction || changeUsesAction;
    if (actionUsed) {
      recordStillActionSource(add, raw, action, repair ? "fallback" : "used", ["prompt"], repair
        ? `fills in for empty repair.${targetUsesAction ? "target" : "change"}`
        : "the edit TARGET / CHANGE falls back to the shot action");
      mentionTexts.push(action.rawValue);
    } else {
      recordStillActionSource(add, raw, action, "unused", ["prompt"], "repair.target / repair.change or shot.notes take precedence");
    }
    if (targetUsesDescription)
      add("shot", shot.id, "description", raw.description, "fallback", {
        affects: ["prompt"],
        note: "repair.target and the action are empty: TARGET falls back to the description",
      });
    else if (raw.description.trim())
      add("shot", shot.id, "description", raw.description, "unused", { note: "TARGET is already supplied by repair.target or the shot action" });
    if (changeUsesNotes) {
      add("shot", shot.id, "notes", shot.notes, "used", { affects: ["prompt"], note: notesResolved(raw.notes, shot.notes) });
      mentionTexts.push(raw.notes);
    } else if (raw.notes.trim())
      add("shot", shot.id, "notes", raw.notes, "unused", { note: "CHANGE comes from repair.change or the shot action; notes are not read" });

    if (repair) {
      const baseMedia = input.refs[0]?.role === "edit-base" ? input.refs[0].mediaId : undefined;
      add("repair", undefined, "generationId", repair.generationId, "used", {
        affects: ["references"],
        note: `selects the frame to edit${baseMedia ? `; base media ${baseMedia}` : ""}`,
      });
      add("repair", undefined, "target", repair.target, repair.target.trim() ? "used" : "unused", {
        affects: repair.target.trim() ? ["prompt"] : undefined,
        note: repair.target.trim() ? "TARGET — describes the base frame" : "empty: TARGET falls back to the shot action/description",
      });
      add("repair", undefined, "change", repair.change, repair.change.trim() ? "used" : "unused", {
        affects: repair.change.trim() ? ["prompt"] : undefined,
        note: repair.change.trim() ? "CHANGE — the only edit requested" : "empty: CHANGE falls back to notes/action/default wording",
      });
      if (repair.protect !== undefined)
        add("repair", undefined, "protect", repair.protect, repair.protect.trim() ? "used" : "unused", {
          affects: repair.protect.trim() ? ["prompt"] : undefined,
          note: repair.protect.trim() ? "KEEP UNCHANGED block" : "empty: no extra KEEP UNCHANGED block",
        });
    } else if (raw.editOf) {
      if (input.refs[0]?.role === "edit-base")
        add("shot", shot.id, "editOf", raw.editOf, "used", { affects: ["references", "prompt"], note: `edit of the keyframe of shot ${raw.editOf}` });
      else add("shot", shot.id, "editOf", raw.editOf, "unused", { note: "the edit base keyframe has no media / is not attached by this compile" });
    }
  } else if (branch === "still") {
    if (effectiveAction.trim()) {
      recordStillActionSource(add, raw, action, "used", ["prompt"], "IN THE FRAME opens with the action");
      mentionTexts.push(action.rawValue);
    } else {
      recordStillActionSource(add, raw, action, "unused", [], "action is empty: IN THE FRAME falls back to the description");
      if (raw.description.trim())
        add("shot", shot.id, "description", raw.description, "fallback", { affects: ["prompt"], note: "action is empty: IN THE FRAME falls back to the description" });
    }
    if (effectiveAction.trim() && raw.description.trim())
      add("shot", shot.id, "description", raw.description, "unused", { note: "action takes precedence over the description" });
    if (raw.notes.trim()) {
      add("shot", shot.id, "notes", shot.notes, "used", { affects: ["prompt"], note: notesResolved(raw.notes, shot.notes) });
      mentionTexts.push(raw.notes);
    }
    if (raw.stillBeat)
      add("shot", shot.id, "stillBeat", raw.stillBeat, "used", {
        affects: ["prompt"],
        note: "selects the continuity beat; a beat other than before also disables THE MOMENT in a still",
      });
  } else {
    /* cast: the set is already framed; the keyframe adds the people on top of it */
    if (effectiveAction.trim()) {
      recordStillActionSource(add, raw, action, "used", ["prompt"], "IN THE FRAME opens with the action");
      mentionTexts.push(action.rawValue);
    } else {
      recordStillActionSource(add, raw, action, "unused", [], "action is empty: IN THE FRAME falls back to the description");
      if (raw.description.trim())
        add("shot", shot.id, "description", raw.description, "fallback", { affects: ["prompt"], note: "action is empty: IN THE FRAME falls back to the description" });
    }
    if (effectiveAction.trim() && raw.description.trim())
      add("shot", shot.id, "description", raw.description, "unused", { note: "action takes precedence over the description" });
    if (raw.notes.trim()) {
      add("shot", shot.id, "notes", shot.notes, "used", { affects: ["prompt"], note: notesResolved(raw.notes, shot.notes) });
      mentionTexts.push(raw.notes);
    }
    if (raw.stillBeat)
      add("shot", shot.id, "stillBeat", raw.stillBeat, "used", {
        affects: ["prompt"],
        note: "selects the continuity beat; a beat other than before also disables THE MOMENT in a still",
      });
  }
  add("shot", shot.id, "duration", raw.duration, "unused", { note: "stills have no duration" });
  recordSet(add, input, { attached: input.refs.some((ref) => ref.role === "set"), reviewIssue: true, scope: "image" });
  recordLocationSelection(
    add,
    input,
    locations,
    locsConsidered,
    branch === "cast"
      ? "the set-cast branch skips location plates: the approved set already fixes the place"
      : "no location in shot",
  );

  /* assets in frame */
  for (const asset of assetsInShot) {
    if (asset.kind === "character" || asset.kind === "prop") {
      const tags = refTags.get(asset.id) ?? [];
      const attached = tags.length > 0 || (branch === "cast" && asset.kind === "prop" && setObjects(ctx).some((object) => object.id === asset.id));
      recordAssetField(add, input, asset, "description", attached ? "unused" : "used", {
        note: attached
          ? "the attached reference carries its look; the description is not repeated"
          : asset.kind === "character" ? "written in the cast paragraph" : "written in the people/objects paragraph",
      });
      recordAssetField(add, input, asset, "locks", "used", { note: "continuity locks written after the reference or description" });
      recordAssetField(add, input, asset, "scale", "used", { note: "size written with the asset" });
      recordAssetField(add, input, asset, "handle", attached ? "used" : "unused", { note: attached ? "names the reference scope" : "not written when no reference is attached" });
      recordAssetRefs(add, input, asset, { note: tags.length ? undefined : "no reference was attached for this asset (no suitable ref, set branch, or over budget)" });
    } else if (asset.kind === "location") {
      if (branch === "cast") {
        recordAssetField(add, input, asset, "description", "unused", { note: "the approved set carries the place; the description is not repeated" });
        recordAssetField(add, input, asset, "locks", "unused", { note: "location locks are used when generating a location plate, not in shot prompts" });
        recordAssetField(add, input, asset, "scale", "used", { note: "real-world location scale written in FIXED PLACE — CRITICAL" });
        if (asset.refs.length) recordAssetRefs(add, input, asset, { status: "unused", note: "the set-cast branch skips location plates: the approved set already fixes the place" });
      } else {
        const tags = refTags.get(asset.id) ?? [];
        recordAssetField(add, input, asset, "description", tags.length ? "unused" : "used", {
          note: tags.length
            ? "the attached plate carries the place's look; FIXED PLACE does not repeat the description"
            : "fixed architectural facts in FIXED PLACE — CRITICAL (never dropped together with the train or steam)",
        });
        recordAssetField(add, input, asset, "locks", "unused", { note: "location locks are used when generating a location plate, not in shot prompts" });
        recordAssetField(add, input, asset, "scale", "used", { note: "real-world location scale written in FIXED PLACE — CRITICAL" });
        if (tags.length) recordAssetField(add, input, asset, "handle", "used", { note: "names the location plate reference" });
        recordAssetRefs(add, input, asset, { note: tags.length ? undefined : "no plate for this view/light was attached (missing reference or over budget)" });
      }
    } else if (asset.kind === "style") {
      recordAssetField(add, input, asset, "description", "unused", { note: "style assets contribute only their reference image" });
      recordAssetField(add, input, asset, "handle", "unused", { note: "style reference scopes do not name the asset" });
      recordAssetField(add, input, asset, "locks", "unused", { note: "style assets contribute only their reference image" });
      recordAssetField(add, input, asset, "scale", "unused", { note: "style assets contribute only their reference image" });
      if (asset.refs.length)
        recordAssetRefs(add, input, asset, { note: (refTags.get(asset.id) ?? []).length ? undefined : "no style reference attached" });
    }
  }
  for (const asset of absent) {
    if (asset.handle)
      add("asset", asset.id, "handle", asset.handle, "used", { affects: ["prompt"], note: "named in the absence line (… is not visible in this shot)" });
    recordAssetField(add, input, asset, "description", "unused", { note: "absent characters only contribute their handle and state" });
  }

  for (const [id, value] of Object.entries(shot.propStates)) {
    if (!value?.trim()) continue;
    const reader = propStateReaders.has(id);
    const inherited = raw.propStates[id] === undefined && original.shot.propStates[id] !== undefined;
    const merged = statePieces(ctx.continuity?.[selectedBeat]?.[id], ctx.assets).some((piece) => value.includes(piece.piece));
    add("shot", shot.id, `propStates.${id}`, value, reader ? "used" : "unused", {
      affects: reader ? ["prompt"] : undefined,
      note:
        [
          inherited ? "inherited from an earlier shot by carryLegacyStates" : undefined,
          merged ? `continuity ${selectedBeat} state merged into the effective value` : undefined,
          !reader ? "this prompt never reads a state for that entity" : undefined,
        ]
          .filter(Boolean)
          .join("; ") || undefined,
    });
  }
  for (const [id, value] of Object.entries(shot.endStates ?? {})) {
    if (!value?.trim()) continue;
    add("shot", shot.id, `endStates.${id}`, value, "unused", { note: "stills have no last frame" });
  }
  add("project", undefined, "assetIds", project.assetIds, "used", { affects: ["prompt"], note: "scanned to find characters absent from the shot" });

  recordContinuity(add, input, {
    applies: true,
    video: false,
    selectedBeat,
    propStateReaders,
    endStateReaders: new Set(),
    conflictsAffectIssues: true,
  });
  recordDialogue(add, input, { image: true });
  recordMentions(add, input, { usedTexts: mentionTexts, plate: false });
  recordBible(add, input, {
    rules: branch === "edit" ? "none" : "still",
    look: branch !== "edit",
    light: {
      text: branch === "still",
      fixed: false,
      match: locsConsidered,
    },
    geography: branch === "still",
    logline: false,
    forbidden: false,
  });
}

/* ------------------------------------ video prompts ------------------------------------ */

function traceVideo(input: CompileTraceInput, add: Add): void {
  const original = input.original;
  const ctx = input.ctx;
  const raw = original.rawShot ?? original.shot;
  const resolved = original.shot;
  const shot = ctx.shot;
  const project = original.project;
  const bible = project.bible;
  const skill = input.skill;
  const shotcaller = skill === "shotcaller";
  const cuts = raw.cuts?.length ? raw.cuts : null;
  const resolvedCuts = ctx.shot.cuts ?? cuts;
  const hasStart = !!input.startFrame;
  const speakers = new Set(raw.dialogue.map((line) => line.assetId));
  const refAssetIds = new Set(input.refs.map((ref) => ref.assetId).filter((id): id is string => !!id));
  const refTags = tagsByAsset(input.refs);
  const assetsInShot = shot.assetIds.map((id) => ctx.assets[id]).filter((asset): asset is Asset => !!asset);
  const chars = assetsInShot.filter((asset) => asset.kind === "character");
  const props = assetsInShot.filter((asset) => asset.kind === "prop");
  const locations = assetsInShot.filter((asset) => asset.kind === "location");
  const absent = project.assetIds
    .map((id) => ctx.assets[id])
    .filter((asset): asset is Asset => !!asset && asset.kind === "character" && !shot.assetIds.includes(asset.id));
  const propsWithState = props.filter((prop) => !!shot.propStates[prop.id]?.trim());
  const locsConsidered = !hasStart && !input.refs.some(ref => ref.role === "set") && locations.length > 0;
  const mentionTexts: string[] = [];

  const addedByMention = shot.assetIds.filter((id) => !raw.assetIds.includes(id));
  add("shot", shot.id, "assetIds", shot.assetIds, "used", {
    affects: ["prompt", "references"],
    note: addedByMention.length ? `mentions added: ${addedByMention.join(", ")}` : undefined,
  });

  /* duration and cuts */
  if (cuts) {
    add("shot", shot.id, "duration", raw.duration, "unused", { note: "multi-shot clips derive their duration from cuts[] (syncCutsDuration)" });
    cuts.forEach((cut, i) => {
      const resolvedCut = resolvedCuts?.[i];
      const actionValue = resolvedCut?.action ?? cut.action;
      const resolvedNote = actionValue !== cut.action ? "mentions resolved in the text" : undefined;
      add("shot", shot.id, `cuts[${i}].action`, actionValue, "used", { affects: ["prompt"], note: resolvedNote });
      mentionTexts.push(cut.action);
      if (cut.travel && cut.mover?.trim()) {
        for (const key of ["travel", "mover", "landmark"] as const) {
          if (cut[key]) add("shot", shot.id, `cuts[${i}].${key}`, resolvedCut?.[key] ?? cut[key], "used", { affects: ["prompt"] });
        }
        mentionTexts.push(cut.mover, cut.landmark ?? "");
      }
      add("shot", shot.id, `cuts[${i}].camera`, resolvedCuts?.[i]?.camera ?? cut.camera, "used", { affects: ["prompt"], note: "CAMERA SHOT n" });
      mentionTexts.push(cut.camera);
      add("shot", shot.id, `cuts[${i}].size`, cut.size, "used", { affects: ["prompt"], note: "LENS LOCK / ACTION TIMING SHOT n" });
      add("shot", shot.id, `cuts[${i}].duration`, cut.duration, "used", { affects: ["prompt"], note: "cut times " + (i + 1) });
      if (cut.lens?.trim()) add("shot", shot.id, `cuts[${i}].lens`, resolvedCuts?.[i]?.lens ?? cut.lens, "used", { affects: ["prompt"], note: "LENS LOCK SHOT n" });
      else if (raw.lens.trim()) add("shot", shot.id, "lens", resolved.lens, "fallback", { affects: ["prompt"], note: `cut ${i + 1} has no lens: falls back to the shot lens` });
    });
    if (raw.size) add("shot", shot.id, "size", raw.size, "unused", { note: "multi-shot timing takes sizes from cuts[]" });
    if (raw.camera.trim()) add("shot", shot.id, "camera", raw.camera, "unused", { note: "multi-shot timing takes cameras from cuts[] (CAMERA SHOT n)" });
    if (raw.action.trim()) add("shot", shot.id, "action", raw.action, "unused", { note: "multi-shot timing writes cuts[].action in ACTION TIMING" });
    if (raw.description.trim()) add("shot", shot.id, "description", raw.description, "unused", { note: "multi-shot timing writes cuts[].action" });
    if (raw.lens.trim() && raw.cuts!.every((cut) => !!(cut.lens ?? "").trim()))
      add("shot", shot.id, "lens", resolved.lens, "unused", { note: "every cut has its own lens" });

  } else {
    if (raw.action.trim()) {
      add("shot", shot.id, "action", shot.action, "used", {
        affects: ["prompt"],
        note: shot.action !== raw.action ? "mentions resolved in the text" : undefined,
      });
      mentionTexts.push(raw.action);
    } else {
      add("shot", shot.id, "action", raw.action, "unused", {
        note: "action is empty: the video prompt falls back to the description",
      });
    }
    if (raw.description.trim()) {
      if (!raw.action.trim()) add("shot", shot.id, "description", raw.description, "fallback", { affects: ["prompt"], note: "action is empty: the video prompt falls back to the description" });
      else add("shot", shot.id, "description", raw.description, "unused", { note: "action takes precedence over the description" });
    }
    add("shot", shot.id, "duration", raw.duration, "used", { affects: ["prompt"], note: skill === "magicut" && raw.duration % 1 !== 0 ? "rounded to whole seconds by magicut" : undefined });
  }
  if (raw.notes.trim()) {
    add("shot", shot.id, "notes", shot.notes, "used", { affects: ["prompt"], note: shot.notes !== raw.notes ? "mentions resolved in the text" : undefined });
    mentionTexts.push(raw.notes);
  }

  /* camera / lens / size per skill */
  if (shotcaller || cuts) {
    if (!cuts && raw.camera.trim()) add("shot", shot.id, "camera", resolved.camera, "used", { affects: ["prompt"], note: "CAMERA line" });
    if (!cuts && raw.lens.trim()) add("shot", shot.id, "lens", resolved.lens, "used", { affects: ["prompt"], note: "LENS LOCK" });
    if (!cuts && raw.size) add("shot", shot.id, "size", resolved.size, "used", { affects: ["prompt"], note: "ACTION TIMING header" });
  } else if (skill === "happydirector") {
    if (raw.camera.trim()) add("shot", shot.id, "camera", resolved.camera, "used", { affects: ["prompt"], note: "CAMERA lock" });
    if (raw.lens.trim()) add("shot", shot.id, "lens", resolved.lens, "used", { affects: ["prompt"], note: "Lens in the CAMERA lock" });
    add("shot", shot.id, "size", resolved.size, "used", { affects: ["prompt"], note: "SHOT 1 size" });
  } else if (skill === "magicut") {
    if (raw.camera.trim()) add("shot", shot.id, "camera", resolved.camera, "used", { affects: ["prompt"], note: "camera inside ACTION TIMING" });
    if (raw.lens.trim()) {
      add("shot", shot.id, "lens", resolved.lens, "used", { affects: ["prompt"], note: "lensFor uses the explicit lens" });
      add("shot", shot.id, "size", resolved.size, "unused", { note: "lensFor uses the explicit lens instead of deriving it from size" });
    } else add("shot", shot.id, "size", resolved.size, "fallback", { affects: ["prompt"], note: "no lens set: lensFor derives the focal length from the shot size" });
  } else {
    if (raw.camera.trim()) add("shot", shot.id, "camera", resolved.camera, "used", { affects: ["prompt"], note: "Camera line" });
    if (raw.lens.trim()) add("shot", shot.id, "lens", resolved.lens, "unused", { note: "motion prompts do not write a lens" });
    add("shot", shot.id, "size", resolved.size, "unused", { note: "motion prompts do not write the shot size" });
  }
  if (raw.stillBeat) add("shot", shot.id, "stillBeat", raw.stillBeat, "unused", { note: "video prompts read the before state and animate the action, not stillBeat" });
  if (raw.stillAction?.trim()) add("shot", shot.id, "stillAction", raw.stillAction, "unused", { note: "video prompts animate the action, not the still's representative instant" });
  if (raw.editOf) add("shot", shot.id, "editOf", raw.editOf, "unused", { note: "videos animate from the keyframe, not from an edit base" });
  recordSet(add, input, { attached: input.refs.some(ref => ref.role === "set"), reviewIssue: false, scope: "video" });

  /* start frame (keyframe) or the references-only path */
  if (hasStart) {
    const keyframe = raw.keyframe;
    add("shot", shot.id, "keyframe", `${keyframe?.id ?? "keyframe"} → ${input.startFrame}`, "used", {
      affects: ["prompt", "start-frame"],
      note: "attached as the start frame, separately from the @image references",
    });
    if (raw.approved === false)
      add("shot", shot.id, "approved", false, "advisory", {
        affects: ["issues"],
        note: "video-approved-keyframe info: the start frame is not approved",
      });
  } else {
    if (raw.keyframe?.mediaId && raw.fromKeyframe === false) {
      add("shot", shot.id, "fromKeyframe", false, "used", {
        affects: ["prompt", "references"],
        note: "law 6: animate from references and text; the keyframe is ignored and the place comes from the plate",
      });
      add("shot", shot.id, "keyframe", `${raw.keyframe.id} → ${raw.keyframe.mediaId}`, "unused", { note: "ignored because shot.fromKeyframe is false" });
    } else if (raw.keyframe) {
      add("shot", shot.id, "keyframe", `${raw.keyframe.id}${raw.keyframe.mediaId ? " → " + raw.keyframe.mediaId : ""}`, "unused", {
        note: raw.keyframe.mediaId ? "no start frame was attached" : "the keyframe has no media id",
      });
    } else {
      add("shot", shot.id, "keyframe", null, "unused", { note: "no keyframe: the video is built from references and text only" });
    }
  }
  recordLocationSelection(
    add,
    input,
    locations,
    locsConsidered,
    hasStart ? "a start frame is attached: location plates are filtered out of the reference list" : "no location in shot",
  );

  /* assets per skill */
  if (shotcaller) {
    for (const asset of assetsInShot) {
      const tags = refTags.get(asset.id) ?? [];
      if (asset.kind === "character" || asset.kind === "prop") {
        const attached = tags.length > 0;
        recordAssetField(add, input, asset, "description", attached ? "unused" : "used", {
          note: attached ? "the attached reference carries its look; the ASSETS line keeps the handle and state" : "written in the ASSETS line (assetLine) because no reference is attached",
        });
        recordAssetField(add, input, asset, "locks", attached ? "unused" : "used", {
          note: attached ? "the reference carries the look; only the short hairstyle lock travels" : "continuity locks written in the ASSETS line",
        });
        recordAssetField(add, input, asset, "scale", attached ? (asset.kind === "prop" ? "used" : "unused") : "used", {
          note: attached ? (asset.kind === "prop" ? "size written in the ASSETS line (a reference carries no size)" : "character references carry their own proportions") : "size written in the ASSETS line",
        });
        recordAssetField(add, input, asset, "handle", "used", { note: attached ? "names the reference scope and tag" : "fallback handle in ASSETS because no reference is attached" });
        recordAssetRefs(add, input, asset, { note: attached ? undefined : "no reference attached (none suitable or over budget)" });
      } else if (asset.kind === "location") {
        recordAssetField(add, input, asset, "description", "unused", { note: "video prompts carry the place through the start frame/plate and the bible geography, not the location description" });
        recordAssetField(add, input, asset, "locks", "unused", { note: "location locks are used when generating a location plate, not in shot prompts" });
        recordAssetField(add, input, asset, "scale", "unused", { note: "location scale is not written into shot prompts" });
        if (!hasStart) {
          if (tags.length) recordAssetField(add, input, asset, "handle", "used", { note: "names the location plate reference" });
          recordAssetRefs(add, input, asset, { note: tags.length ? undefined : "no plate for this view/light was attached" });
        } else if (asset.refs.length) {
          recordAssetRefs(add, input, asset, { status: "unused", note: "location plates are filtered out when a start frame is attached" });
        }
        recordAssetField(add, input, asset, "handle", tags.length ? "used" : "unused", { note: tags.length ? undefined : "no reference scope names this location" });
      } else {
        recordAssetField(add, input, asset, "description", "unused", { note: "style assets contribute only their reference image" });
        recordAssetField(add, input, asset, "handle", "unused", { note: "style reference scopes do not name the asset" });
        recordAssetField(add, input, asset, "locks", "unused", { note: "style assets contribute only their reference image" });
        recordAssetField(add, input, asset, "scale", "unused", { note: "style assets contribute only their reference image" });
        if (asset.refs.length) recordAssetRefs(add, input, asset, { note: tags.length ? undefined : "no style reference attached" });
      }
    }
    for (const asset of absent) {
      if (asset.handle) add("asset", asset.id, "handle", asset.handle, "used", { affects: ["prompt"], note: "named in ABSENT/" + "NOBODY ELSE lines" });
      recordAssetField(add, input, asset, "description", "unused", { note: "absent characters only contribute their handle and state" });
    }
  } else if (skill === "happydirector") {
    for (const asset of assetsInShot) {
      const tags = refTags.get(asset.id) ?? [];
      if (refAssetIds.has(asset.id)) {
        const propScale = asset.kind === "prop" && !!asset.scale;
        recordAssetField(add, input, asset, "description", "unused", { note: "the attached reference carries its look; the REFERENCES line does not repeat the description" });
        recordAssetField(add, input, asset, "locks", (asset.kind === "character" || asset.kind === "prop") ? "used" : "unused", { note: "written in the WARDROBE/OBJECT locks" });
        recordAssetField(add, input, asset, "scale", propScale ? "used" : "unused", { note: propScale ? "size written in the REFERENCES line (a reference carries no size)" : "the reference carries its own proportions or place scale" });
        recordAssetField(add, input, asset, "handle", "used", { note: "names its @image tag in REFERENCES" });
        recordAssetRefs(add, input, asset, {});
        continue;
      }
      if (asset.kind === "character" || asset.kind === "prop") {
        recordAssetField(add, input, asset, "description", "used", { note: "no reference attached: written as a CHARACTER/OBJECT line with assetLine" });
        recordAssetField(add, input, asset, "scale", "used", { note: "no reference attached: size written with assetLine" });
        recordAssetField(add, input, asset, "locks", "used", { note: "written in the LOCKS block (WARDROBE / OBJECT)" });
        const handleUsed =
          ((asset.kind === "prop" || asset.kind === "character") && !!shot.propStates[asset.id]?.trim()) ||
          !!shot.endStates?.[asset.id]?.trim() ||
          (asset.kind === "character" && speakers.has(asset.id));
        recordAssetField(add, input, asset, "handle", handleUsed ? "used" : "unused", {
          note: handleUsed ? "named in a STATE/END/dialogue line although no @image tag exists" : "no reference tag and not named in a state, ending or dialogue line",
        });
        if (asset.refs.length) recordAssetRefs(add, input, asset, { status: "unused", note: "no reference attached (none suitable or over budget)" });
      } else if (asset.kind === "location") {
        recordAssetField(add, input, asset, "description", "unused", { note: hasStart ? "a start frame fixes the place; no location plate is attached" : "no location plate is attached: the place comes from the bible geography" });
        recordAssetField(add, input, asset, "handle", "unused", { note: "no reference or prompt line names this location without a plate" });
        recordAssetField(add, input, asset, "locks", "unused", { note: "location locks are used when generating a location plate, not in shot prompts" });
        recordAssetField(add, input, asset, "scale", "unused", { note: "location scale is not written into shot prompts" });
        if (asset.refs.length) recordAssetRefs(add, input, asset, { status: "unused", note: hasStart ? "location plates are filtered out when a start frame is attached" : "no plate for this view/light was attached" });
      } else {
        recordAssetField(add, input, asset, "description", "unused", { note: "style assets contribute only their reference image" });
        recordAssetField(add, input, asset, "handle", "unused", { note: "style reference scopes do not name the asset" });
        recordAssetField(add, input, asset, "locks", "unused", { note: "style assets contribute only their reference image" });
        recordAssetField(add, input, asset, "scale", "unused", { note: "style assets contribute only their reference image" });
        if (asset.refs.length) recordAssetRefs(add, input, asset, { note: tags.length ? undefined : "no style reference attached" });
      }
    }
    for (const asset of absent) {
      if (asset.handle) add("asset", asset.id, "handle", asset.handle, "used", { affects: ["prompt"], note: "named in the PEOPLE / absence line" });
      recordAssetField(add, input, asset, "description", "unused", { note: "absent characters only contribute their handle and state" });
    }
  } else if (skill === "magicut") {
    for (const asset of assetsInShot) {
      const tags = refTags.get(asset.id) ?? [];
      if (asset.kind === "character" || asset.kind === "prop") {
        const attached = tags.length > 0;
        recordAssetField(add, input, asset, "description", attached ? "unused" : "used", {
          note: attached ? "the attached reference carries its look; the ASSETS line keeps the handle and scene" : "written in the ASSETS line (assetLine) because no reference is attached",
        });
        recordAssetField(add, input, asset, "locks", attached ? "unused" : "used", {
          note: attached ? "the reference carries the look; only the short hairstyle lock travels" : "continuity locks written in the ASSETS line",
        });
        recordAssetField(add, input, asset, "scale", attached ? (asset.kind === "prop" ? "used" : "unused") : "used", {
          note: attached ? (asset.kind === "prop" ? "size written in the ASSETS line (a reference carries no size)" : "character references carry their own proportions") : "size written in the ASSETS line",
        });
        recordAssetField(add, input, asset, "handle", "used", { note: attached ? "names the reference scope and tag" : "fallback handle in ASSETS because no reference is attached" });
        recordAssetRefs(add, input, asset, { note: attached ? undefined : "no reference attached (none suitable or over budget)" });
      } else if (asset.kind === "location") {
        recordAssetField(add, input, asset, "description", "unused", { note: "video prompts carry the place through the start frame/plate and the bible geography, not the location description" });
        recordAssetField(add, input, asset, "locks", "unused", { note: "location locks are used when generating a location plate, not in shot prompts" });
        recordAssetField(add, input, asset, "scale", "unused", { note: "location scale is not written into shot prompts" });
        if (!hasStart) {
          if (tags.length) recordAssetField(add, input, asset, "handle", "used", { note: "names the location plate reference" });
          recordAssetRefs(add, input, asset, { note: tags.length ? undefined : "no plate for this view/light was attached" });
        } else if (asset.refs.length) {
          recordAssetRefs(add, input, asset, { status: "unused", note: "location plates are filtered out when a start frame is attached" });
        }
        recordAssetField(add, input, asset, "handle", tags.length ? "used" : "unused", { note: tags.length ? undefined : "no reference scope names this location" });
      } else {
        recordAssetField(add, input, asset, "description", "unused", { note: "style assets contribute only their reference image" });
        recordAssetField(add, input, asset, "handle", "unused", { note: "style reference scopes do not name the asset" });
        recordAssetField(add, input, asset, "locks", "unused", { note: "style assets contribute only their reference image" });
        recordAssetField(add, input, asset, "scale", "unused", { note: "style assets contribute only their reference image" });
        if (asset.refs.length) recordAssetRefs(add, input, asset, { note: tags.length ? undefined : "no style reference attached" });
      }
    }
    for (const asset of absent) {
      if (asset.handle) add("asset", asset.id, "handle", asset.handle, "used", { affects: ["prompt"], note: "named in THE CAST / absence line" });
      recordAssetField(add, input, asset, "description", "unused", { note: "absent characters only contribute their handle and state" });
    }
  } else {
    for (const asset of assetsInShot) {
      const tags = refTags.get(asset.id) ?? [];
      if (asset.kind === "character") {
        const attached = tags.length > 0;
        recordAssetField(add, input, asset, "description", attached ? "unused" : "used", {
          note: attached ? "the attached reference carries its look; motion prompts never re-describe it" : "no reference attached: written in the text-only fallback line",
        });
        recordAssetField(add, input, asset, "locks", "used", { note: "written in What holds still and stays the same" });
        recordAssetField(add, input, asset, "scale", attached ? "unused" : "used", { note: attached ? "the reference carries its own proportions" : "written in the text-only fallback line" });
        const handleUsed = attached || !!shot.propStates[asset.id]?.trim() || !!shot.endStates?.[asset.id]?.trim() || speakers.has(asset.id);
        recordAssetField(add, input, asset, "handle", handleUsed ? "used" : "unused", {
          note: handleUsed ? "names its reference scope / place / ending / dialogue line" : "not referenced by a tag, place, ending or dialogue line",
        });
        if (asset.refs.length) recordAssetRefs(add, input, asset, { note: attached ? undefined : "no reference attached (none suitable or over budget)" });
      } else if (asset.kind === "prop") {
        const attached = tags.length > 0;
        recordAssetField(add, input, asset, "description", attached ? "unused" : "used", {
          note: attached ? "the attached reference carries its design; motion prompts never re-describe it" : "no reference attached: written in the text-only fallback line",
        });
        recordAssetField(add, input, asset, "locks", attached ? "unused" : "used", { note: attached ? "motion prompts write character locks, not prop locks" : "written in the text-only fallback line" });
        recordAssetField(add, input, asset, "scale", attached ? "unused" : "used", { note: attached ? "motion prompts do not write asset scale" : "written in the text-only fallback line" });
        const handleUsed = attached || !!shot.propStates[asset.id]?.trim() || !!shot.endStates?.[asset.id]?.trim();
        recordAssetField(add, input, asset, "handle", handleUsed ? "used" : "unused", {
          note: handleUsed ? "names its reference scope / object state / ending" : "not referenced by a tag, state or ending",
        });
        if (asset.refs.length) recordAssetRefs(add, input, asset, { note: attached ? undefined : "no reference attached (none suitable or over budget)" });
      } else if (asset.kind === "location") {
        recordAssetField(add, input, asset, "description", "unused", { note: "motion prompts carry the place through the start frame/plate, not the location description" });
        recordAssetField(add, input, asset, "locks", "unused", { note: "location locks are used when generating a location plate, not in shot prompts" });
        recordAssetField(add, input, asset, "scale", "unused", { note: "location scale is not written into shot prompts" });
        if (!hasStart) {
          if (tags.length) recordAssetField(add, input, asset, "handle", "used", { note: "names the location plate reference" });
          recordAssetRefs(add, input, asset, { note: tags.length ? undefined : "no plate for this view/light was attached" });
        } else if (asset.refs.length) {
          recordAssetRefs(add, input, asset, { status: "unused", note: "location plates are filtered out when a start frame is attached" });
        }
        recordAssetField(add, input, asset, "handle", tags.length ? "used" : "unused", { note: tags.length ? undefined : "no reference scope names this location" });
      } else {
        recordAssetField(add, input, asset, "description", "unused", { note: "style assets contribute only their reference image" });
        recordAssetField(add, input, asset, "handle", "unused", { note: "style reference scopes do not name the asset" });
        recordAssetField(add, input, asset, "locks", "unused", { note: "style assets contribute only their reference image" });
        recordAssetField(add, input, asset, "scale", "unused", { note: "style assets contribute only their reference image" });
        if (asset.refs.length) recordAssetRefs(add, input, asset, { note: tags.length ? undefined : "no style reference attached" });
      }
    }
    for (const asset of absent) {
      recordAssetField(add, input, asset, "handle", "unused", { note: "motion prompts do not mention characters absent from the shot" });
      recordAssetField(add, input, asset, "description", "unused", { note: "absent characters are not written into motion prompts" });
    }
  }

  const propStateReaders = new Set<string>();
  if (shotcaller || skill === "magicut") {
    for (const asset of [...chars, ...props, ...absent]) propStateReaders.add(asset.id);
  } else if (skill === "happydirector") {
    for (const id of refAssetIds) propStateReaders.add(id);
    for (const asset of [...chars, ...props, ...absent]) propStateReaders.add(asset.id);
  } else {
    for (const asset of [...chars, ...props]) propStateReaders.add(asset.id);
  }
  const endStateReaders = new Set<string>();
  if (skill !== "magicut") for (const asset of [...chars, ...props]) endStateReaders.add(asset.id);

  for (const [id, value] of Object.entries(shot.propStates)) {
    if (!value?.trim()) continue;
    const reader = propStateReaders.has(id);
    const inherited = raw.propStates[id] === undefined && resolved.propStates[id] !== undefined;
    const merged = statePieces(ctx.continuity?.before?.[id], ctx.assets).some((piece) => value.includes(piece.piece));
    add("shot", shot.id, `propStates.${id}`, value, reader ? "used" : "unused", {
      affects: reader ? ["prompt"] : undefined,
      note:
        [
          inherited ? "inherited from an earlier shot by carryLegacyStates" : undefined,
          merged ? "continuity before state merged into the effective value" : undefined,
          !reader
            ? skill === "motion"
              ? "motion prompts only write states for characters and props in the shot"
              : skill === "happydirector"
                ? "no reference or prop state line reads a state for that entity"
                : "this skill does not write a state for that entity"
            : undefined,
        ]
          .filter(Boolean)
          .join("; ") || undefined,
    });
  }
  for (const [id, value] of Object.entries(shot.endStates ?? {})) {
    if (!value?.trim()) continue;
    const reader = endStateReaders.has(id);
    add("shot", shot.id, `endStates.${id}`, value, reader ? "used" : "unused", {
      affects: reader ? ["prompt"] : undefined,
      note: [
        value !== (raw.endStates?.[id] ?? "") ? "merges continuity.after with the shot's end state" : undefined,
        !reader ? (skill === "magicut" ? "magicut does not write end states" : "endLine only writes characters and props in the shot") : undefined,
      ]
        .filter(Boolean)
        .join("; ") || undefined,
    });
  }
  if (skill === "motion") add("project", undefined, "assetIds", project.assetIds, "unused", { note: "motion prompts do not list absent characters" });
  else add("project", undefined, "assetIds", project.assetIds, "used", { affects: ["prompt"], note: "scanned to find characters absent from the shot (and props absent when object rules apply)" });

  recordContinuity(add, input, {
    applies: true,
    video: true,
    selectedBeat: "before",
    propStateReaders,
    endStateReaders,
    conflictsAffectIssues: true,
  });
  recordDialogue(add, input, { image: false });
  recordMentions(add, input, { usedTexts: mentionTexts, plate: false });

  /* shotcaller writes only side rules + object/count rules; the other skills differ. */
  let rules: BibleUse["rules"];
  if (shotcaller) {
    const here = new Set(props.map((prop) => prop.id));
    const away = project.assetIds
      .map((id) => ctx.assets[id])
      .filter((asset): asset is Asset => !!asset && asset.kind === "prop" && !here.has(asset.id) && !!asset.handle)
      .map((asset) => asset.handle.trim().split(/\s+/).pop()!.toLowerCase());
    const objectRules = bible.rules
      .filter((rule) => COUNT_RULE.test(rule) && !/^\s*(audio|sound|music)\b/i.test(rule) && !isSideRule(rule))
      .map((rule) => (rule.match(/[^.!?]+[.!?]*/g) ?? [rule]).filter((sentencePart) => !away.some((word) => new RegExp(`\\b${word}\\b`, "i").test(sentencePart))).join("").trim())
      .filter(Boolean);
    const sideUsed = chars.length >= 2;
    const statesPresent = propsWithState.length > 0;
    rules = (rule) => {
      if (isSideRule(rule)) {
        if (sideUsed) return { used: true, note: "written in SCREEN POSITIONS (two or more characters in frame)" };
        return { used: false, note: "side rules are only written with two or more characters in frame" };
      }
      if (isGazeRule(rule)) {
        if (chars.length) return { used: true, note: "written in EYELINES — WHERE THEY LOOK" };
        return { used: false, note: "gaze rules need a character in frame" };
      }
      if (COUNT_RULE.test(rule) && !/^\s*(audio|sound|music)\b/i.test(rule)) {
        if (statesPresent && objectRules.includes(rule.trim())) return { used: true, note: "written in THE OBJECTS + count rules" };
        if (!statesPresent) return { used: false, note: "object/count rules are only written when a prop in the shot has a state" };
        return { used: false, note: "the rule names a prop absent from this shot, so it was filtered out" };
      }
      if (/^\s*(audio|sound|music)\b/i.test(rule)) return { used: false, note: "shotcaller handles sound in the AUDIO block, not as a bible rule" };
      return { used: false, note: "shotcaller only writes side, gaze and object/count rules, not general bible rules" };
    };
  } else if (skill === "magicut") {
    rules = (rule) => {
      if (COUNT_RULE.test(rule)) return { used: true, note: "written in LOCKS counts" };
      if (isGazeRule(rule) && chars.length) return { used: true, note: "written in EYELINES — WHERE THEY LOOK" };
      return { used: false, note: "only one/single/exactly/only and gaze rules reach magicut" };
    };
  } else rules = "all";

  recordBible(add, input, {
    rules,
    look: skill === "shotcaller" || skill === "happydirector",
    light: { text: true, fixed: true, match: locsConsidered },
    geography: skill !== "motion",
    logline: skill === "magicut",
    forbidden: true,
  });
}

/* ------------------------------------ public builder ------------------------------------ */

/** Build the deterministic provenance manifest for a completed compile. */
export function buildPromptTrace(input: CompileTraceInput): PromptTrace {
  const { add, list } = traceCollector();
  if (input.kind === "image") traceImage(input, add);
  else traceVideo(input, add);
  return {
    schema: TRACE_SCHEMA,
    kind: input.kind,
    model: input.model,
    skill: input.skill,
    target: input.target,
    shotId: input.ctx.shot.id,
    promptHash: hashPrompt(input.prompt),
    sources: list(),
    references: referencesFor(input),
    issues: input.issues.map((issue) => ({ ...issue })),
  };
}
