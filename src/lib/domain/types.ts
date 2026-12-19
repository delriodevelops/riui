/**
 * Domain model. Everything a project needs to stay coherent lives here as data:
 * the bible (look, light, geography, rules), reusable assets with their reference
 * images, and the shots that use them. Prompts are never stored as the source of
 * truth: they are compiled from this data by src/lib/prompting.
 */

import type { StateBeat, StateEvent } from "./continuity";
import type { AssistantAction } from "./assistant-actions";

export type AssetKind = "character" | "location" | "prop" | "style";

/** What a reference image is for. Each role contributes one thing and nothing else. */
export type RefRole =
  | "face" // identity only (castkit station 0)
  | "outfit" // wardrobe only (castkit station 2)
  | "sheet" // 3-panel character sheet: face + outfit (castkit station 4)
  | "plate" // empty location, master view (scenecraft plate A)
  | "reverse" // same location, reverse angle (scenecraft plate C)
  | "object" // a prop on flat 18% grey
  | "style" // look / grade reference
  | "sweep"; // locations: one continuous 360° pan of the empty place (video); angle plates come from it

export const REF_ROLES_BY_KIND: Record<AssetKind, RefRole[]> = {
  character: ["sheet", "face", "outfit"],
  location: ["plate", "reverse"],
  prop: ["object"],
  style: ["style"],
};

export interface Media {
  id: string;
  type: "image" | "video" | "audio" | "document";
  originalName?: string;
  file: string; // file name inside data/media
  mime: string;
  width?: number;
  height?: number;
  /** URL of the same file on the generation provider, cached after the first upload. */
  remote?: Record<string, string>;
  createdAt: string;
}

export interface AssetRef {
  role: RefRole;
  mediaId: string;
  /** For locations: which view this plate shows ("master", "reverse"...). */
  view?: string;
  /** Use only the face panel when a canonical sheet supplies identity for another outfit. */
  facePanelOnly?: boolean;
  /**
   * For location plates: the bible light state this variant shows ("lanterns off"). Empty = the base
   * plate, in the first light state. A variant is an edit of the base: same place, only the light.
   */
  light?: string;
}

/** The base reference of a role: never a light variant. */
export const baseRef = (a: Pick<Asset, "refs">, role: RefRole) => a.refs.find((r) => r.role === role && !r.light);

/** The plate for a view and a light state: the variant for that light when there is one, else the base. */
export function plateFor(a: Pick<Asset, "refs">, view: "master" | "reverse", light?: string): AssetRef | undefined {
  const role: RefRole = view === "reverse" ? "reverse" : "plate";
  const want = light?.trim().toLowerCase();
  const variant = want ? a.refs.find((r) => r.role === role && r.light?.toLowerCase() === want) : undefined;
  return variant ?? baseRef(a, role) ?? (view === "reverse" ? plateFor(a, "master", light) : undefined);
}

export interface Asset {
  id: string;
  kind: AssetKind;
  /** Display name. Never written into prompts (the skills forbid names). */
  name: string;
  /**
   * Unique handle for @mentions (e.g. "elena"), unique across the library so it
   * is unique in every project that uses the asset. Never written into prompts:
   * a mention compiles to the visual handle.
   */
  slug: string;
  /** Visual handle used inside prompts, e.g. "the woman in the garnet coat". */
  handle: string;
  /** Canonical description in English, used verbatim in every prompt. */
  description: string;
  /** Continuity locks that travel with the asset into every shot it appears in. */
  locks: string[];
  /** Real-world size, so the model never guesses scale (e.g. "4.3 m tall"). */
  scale?: string;
  refs: AssetRef[];
  tags: string[];
  /** Characters only: how they sound (voicesheet-v1). */
  voice?: Voice;
  /** Reference pose only. The shot and dialogue still determine mouth movement. */
  dentalReference?: "closed" | "slightly-parted";
  createdAt: string;
  updatedAt: string;
}

/**
 * A character's voice. The design text is written once (voicesheet stage 2);
 * the clip is generated with a voice provider (ElevenLabs, direct or through
 * Krea) and the voice video is that clip on a black frame (stage 4), which is
 * how Seedance and MAGI-2 take a voice as a reference.
 */
export interface Voice {
  provider: string;
  voiceId?: string;
  /** Voice design description: gender, age range, accent, timbre, attitude. */
  design: string;
  /** Tagged pangram or sample line used for the reference clip. */
  sample: string;
  clipMediaId?: string;
  videoMediaId?: string;
  /**
   * voicesheet stage 7: the generated two-panel speaking reference (Seedance). When it
   * exists it replaces the black voice video as the character's @video reference and
   * governs face, hair, voice and performance, never the outfit (Joey RE #27→#28).
   */
  sheetVideoMediaId?: string;
}

export interface DialogueLine {
  assetId: string;
  /** The words, in the language they are spoken in. */
  line: string;
  /** Delivery in English (e.g. "quietly, without looking up"). */
  delivery?: string;
  /** Generated line read for this shot, used as reference audio. */
  audioMediaId?: string;
}

export interface LightState {
  /** Short name the shots refer to, e.g. "lanterns on". */
  name: string;
  /** What the light is in this state, in English. */
  light: string;
  /**
   * The light changes during the shot (lanterns going out): its text says how,
   * the keyframe takes the opening instant and video prompts stop saying the
   * light never changes.
   */
  transition?: boolean;
}

export interface Bible {
  logline: string;
  /** Look and finish, verbatim in every image prompt. */
  look: string;
  /** Light and time of day shared by every shot, verbatim in every prompt. */
  light: string;
  /**
   * When the light changes during the film (lanterns go out), one entry per
   * state; each shot names its own (Shot.lightState) and gets only that one.
   * The first is the master look used by references, plates and sweeps.
   */
  lightStates?: LightState[];
  /**
   * Fixed map of the location with world-anchored positions and distances.
   * Lesson learned: character-relative directions ("her right") flip between
   * shots; anchor to the place instead ("between her and the platform edge").
   */
  geography: string;
  /** Global continuity rules (counts, states, who never shares a frame...). */
  rules: string[];
  /**
   * Things that must never happen, written as plain facts ("a second suitcase
   * appears"). HappyWan gets them as its "IF ANY OF THE BELOW HAPPENS" block;
   * other models get them as inline negations (shotcaller forbids a block).
   */
  forbidden: string[];
}

export type ShotSize = "GPG" | "PG" | "PA" | "PM" | "PMC" | "PP" | "PPP" | "PD" | "INSERTO";

export const SHOT_SIZES: { id: ShotSize; label: string; en: string }[] = [
  { id: "GPG", label: "Gran plano general", en: "extreme wide shot" },
  { id: "PG", label: "Plano general", en: "wide shot" },
  { id: "PA", label: "Plano americano", en: "medium-long shot, knees up" },
  { id: "PM", label: "Plano medio", en: "medium shot, waist up" },
  { id: "PMC", label: "Plano medio corto", en: "medium close-up, chest up" },
  { id: "PP", label: "Primer plano", en: "close-up" },
  { id: "PPP", label: "Primerísimo primer plano", en: "extreme close-up" },
  { id: "PD", label: "Plano detalle", en: "detail shot" },
  { id: "INSERTO", label: "Inserto", en: "insert shot" },
];

export type GenerationStatus = "queued" | "running" | "done" | "failed" | "cancelled";

export interface Generation {
  id: string;
  kind: "image" | "video";
  provider: string;
  model: string;
  prompt: string;
  /** Media ids attached, in the exact order the prompt refers to them. */
  refs: string[];
  startFrame?: string;
  endFrame?: string;
  params: Record<string, unknown>;
  seed?: number;
  jobId?: string;
  status: GenerationStatus;
  progress?: number;
  mediaId?: string;
  error?: string;
  /** Estimated cost in USD, from the model catalogue. */
  cost?: number | null;
  createdAt: string;
  finishedAt?: string;
}

export const REVIEW_FACTS = ["identity", "wardrobe", "place", "light", "props", "position", "composition"] as const;
export type ReviewFact = (typeof REVIEW_FACTS)[number];
export type ReviewStatus = "pass" | "fail" | "unknown" | "not-visible";
export interface VisualAudit {
  generationId: string;
  model: string;
  provider: string;
  referenceIds: string[];
  auditedAt: string;
  checks: Partial<Record<ReviewFact, { status: ReviewStatus; evidence: string }>>;
  repair?: { fact: ReviewFact; target: string; change: string; protect: string };
}

export interface ShotRepair {
  generationId: string;
  target: string;
  change: string;
  protect?: string;
}

export interface ShotReview {
  generationId: string;
  checks: Partial<Record<ReviewFact, ReviewStatus>>;
  notes?: string;
}

export interface Shot {
  id: string;
  /** Unique in the project; @slug points at this shot's keyframe. */
  slug: string;
  title: string;
  size: ShotSize;
  /** The script's description, in the project's language. */
  description: string;
  /** Visible action in English, timed if useful. Feeds image and video prompts. */
  action: string;
  /** Camera placement, height, distance, movement. */
  camera: string;
  /** Lens / field of view, e.g. "47° (50mm)". */
  lens: string;
  duration: number;
  /** Assets present in the frame, in reference order. */
  assetIds: string[];
  /** Which location view the shot uses ("master", "reverse"). */
  view: string;
  /** Name of the bible light state for this shot; empty = the first one. */
  lightState?: string;
  /** State of each prop in this shot (assetId -> state), e.g. envelope: "in her hands". */
  propStates: Record<string, string>;
  /** Script changes in the order they happen within each beat. */
  stateEvents?: StateEvent[];
  resetContinuity?: boolean;
  cameraViewId?: string | null;
  axisSide?: "A" | "B" | "on-axis" | null;
  axisReason?: string;
  /** A storyboard may choose a representative instant later than the clip opening. */
  stillBeat?: StateBeat;
  stillAction?: string;
  /**
   * Where each person or prop ends up by the last frame (assetId -> place), anchored to the location.
   * The next shot starts from here when it does not say otherwise.
   */
  // HANAMI: every clip placed the friends anew; they swapped sides and never got further down the
  // promenade from one shot to the next.
  endStates?: Record<string, string>;
  /**
   * Shot calling (shotcaller-v2): one clip that holds several shots with hard cuts between them.
   * Empty = one continuous shot described by size, camera, lens and action. When set, the clip's
   * duration is the sum of the cuts, and the keyframe and set are framed like the first cut.
   */
  cuts?: Cut[];
  /** Build the keyframe as an edit of another shot's keyframe (Target / Change / Protected). */
  editOf?: string;
  /** Spoken lines. Empty means nobody speaks (and the prompt says so). */
  dialogue: DialogueLine[];
  /** Free-text extra instructions for this shot. */
  notes: string;
  /**
   * The empty set seen from this shot's camera, made from the location plate. When it is done,
   * the keyframe is built as an edit of it that adds the cast: the place and the composition are
   * fixed before any person enters (HANAMI: fresh keyframes reinvented the place every time).
   */
  set?: Generation;
  /**
   * false = animate from references and text only, ignoring the keyframe (law 6 allows it, with a
   * warning). Undefined or true = the keyframe, when there is one, is the start frame.
   */
  fromKeyframe?: boolean;
  keyframe?: Generation;
  keyframeVersions: Generation[];
  video?: Generation;
  videoVersions: Generation[];
  approved: boolean;
  approvedKeyframes?: string[];
  /** A completed legacy set has no review flag. New sets await review. */
  setApproved?: boolean;
  /** A regeneration can finish alongside the currently approved keyframe. */
  keyframeCandidate?: Generation;
  setCandidate?: Generation;
  setVersions?: Generation[];
  videoCandidate?: Generation;
  approvedSets?: string[];
  reviews?: Record<string, ShotReview>;
  visualAudits?: Record<string, VisualAudit>;
}

/**
 * Loose material of a project: anything dropped in that is not (yet) an asset
 * reference — moodboards, a video reference, a sound, a sketch. It can be
 * mentioned with @slug and promoted to an asset later.
 */
/** One shot inside a multi-shot clip. */
export interface Cut {
  size: ShotSize;
  /** Position, height, distance and movement, in English. */
  camera: string;
  lens?: string;
  /** Seconds; the cuts of a clip add up to its duration. */
  duration: number;
  /** What happens, in English, with timed beats; @mentions allowed. */
  action: string;
}

/** A clip with cuts lasts as long as its cuts together. */
export function syncCutsDuration(shot: Shot) {
  if (shot.cuts?.length) shot.duration = Math.round(shot.cuts.reduce((t, c) => t + c.duration, 0) * 10) / 10;
}

/** The shot as its first frame sees it: a multi-shot clip opens on its first cut. */
export function firstCutShot(shot: Shot): Shot {
  const c = shot.cuts?.[0];
  return c ? { ...shot, size: c.size, camera: c.camera, lens: c.lens ?? shot.lens, action: c.action, duration: c.duration } : shot;
}

/** The media id the shot's video starts from, or undefined when it is animated from references only. */
export const startFrameOf = (shot: Pick<Shot, "keyframe" | "fromKeyframe">): string | undefined =>
  shot.fromKeyframe === false ? undefined : shot.keyframe?.mediaId;

export function setKeyframeApproval(shot: Shot, approved: boolean) {
  shot.approved = approved;
  if (!shot.keyframe?.mediaId) return;
  const id = shot.keyframe.id;
  const previous = shot.approvedKeyframes ?? [];
  shot.approvedKeyframes = approved ? [...new Set([...previous, id])] : previous.filter((entry) => entry !== id);
}

export interface Resource {
  id: string;
  slug: string;
  /** Display name, in the user's language. */
  name: string;
  mediaId: string;
  type: Media["type"];
  /** What it shows, in English. Used when a prompt mentions it. */
  note: string;
  /** Original file name, when it came from an upload. */
  file?: string;
  /** An angle plate taken from a location's 360° sweep (degrees clockwise from the master view). */
  sweep?: { assetId: string; angle: number };
  createdAt: string;
}

/** What the assistant understood the last time material was dropped in. */
export interface IntakeReport {
  at: string;
  summary: string;
  questions: string[];
  /** Short lines: "Personaje «Elena» con 2 referencias"… */
  created: string[];
  documents?: { name: string; warning?: string }[];
}

export interface ProjectSettings {
  imageModel: string;
  videoModel: string;
  aspect: "16:9" | "2.35:1" | "9:16" | "1:1" | "4:3";
  videoResolution: "480p" | "720p" | "1080p";
  draft: boolean;
  /** Attach each speaker's voice video (@videoN) to clips. Off: voice and lip-sync go only by
   *  the @audio lines, which costs less per clip. Default on. */
  voiceSheets?: boolean;
}

export interface VisualVariant {
  id: string;
  assetId: string;
  name: string;
  /** Visible change in English. Used by the scoped edit compiler. */
  change: string;
  role: "outfit" | "sheet" | "object";
  parentId?: string;
  mediaId?: string;
  generationId?: string;
  approved: boolean;
}

export interface SpatialView {
  id: string;
  assetId: string;
  mediaId: string;
  name: string;
  view: "master" | "reverse";
  landmarks: string;
  light?: string;
  /** A manually reviewed plate can have unknown geometry. */
  azimuth?: number;
  verified: boolean;
}

export interface Project {
  id: string;
  name: string;
  script: string;
  bible: Bible;
  /** Assets from the library used in this project. */
  assetIds: string[];
  shots: Shot[];
  /** Editorial decisions use output frames at 24 fps and leave shot continuity intact. */
  edit?: {
    order?: string[];
    trims?: Record<string, ClipTrim>;
  };
  /** Loose material (see Resource). */
  resources: Resource[];
  lastIntake?: IntakeReport;
  visualVariants?: VisualVariant[];
  spatialViews?: SpatialView[];
  settings: ProjectSettings;
  createdAt: string;
  updatedAt: string;
  /** Auditable record of assistant/MCP edits. Older projects omit it. */
  assistantActions?: AssistantAction[];
}

export interface ClipTrim {
  mediaId: string;
  in: number;
  out: number;
}

export interface Library {
  assets: Asset[];
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  imageModel: "google/nano-banana-pro",
  videoModel: "bytedance/seedance-2-5",
  aspect: "16:9",
  videoResolution: "720p",
  draft: true,
};

export const EMPTY_BIBLE: Bible = { logline: "", look: "", light: "", geography: "", rules: [], forbidden: [] };
