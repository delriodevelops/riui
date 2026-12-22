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
  /**
   * For a reverse plate: the master plate media id it was edited or swept from. A reverse made from
   * the plate is the same place; a reverse uploaded or generated on its own is unproven and gets a
   * warning, because it can show different architecture, tracks or columns.
   */
  derivedFrom?: string;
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
  /** Clock props only: the fixed hour every face/hands show across every prompt. */
  clockTime?: string;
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
   * governs face, hair, voice and performance, never the outfit (muestreo de prompts RE #27→#28).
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
  /** Durable key so a retried confirmation cannot submit the same paid job twice. */
  idempotencyKey?: string;
  /** Set once the finished media has been saved and attached; polling is idempotent after this. */
  finalizedAt?: string;
  /** A submit crashed after the request may have reached the provider; needs explicit reconciliation. */
  reconcileRequired?: boolean;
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
  /** Present when more than one judge evaluated the same image. */
  judges?: VisualAuditJudge[];
  agreement?: Partial<Record<ReviewFact, AuditAgreement>>;
  disagreementFacts?: ReviewFact[];
}

export interface VisualAuditJudge {
  provider: string;
  model: string;
  checks: Partial<Record<ReviewFact, { status: ReviewStatus; evidence: string }>>;
  repair?: { fact: ReviewFact; target: string; change: string; protect: string };
}

export interface AuditAgreement {
  /** Fraction of judges that chose the consensus status; 0 when there is no consensus. */
  ratio: number;
  consensus?: ReviewStatus;
  statuses: Partial<Record<ReviewStatus, number>>;
}

/** A human label paired with one judge's prediction, for calibration statistics. */
export interface CalibrationObservation {
  id: string;
  generationId: string;
  model: string;
  fact: ReviewFact;
  predicted: ReviewStatus;
  human: ReviewStatus;
  note?: string;
  createdAt: string;
}

export type TemporalFact = "duration" | "cuts" | "audio" | "dialogue" | "motion";

export interface TemporalSample {
  atS: number;
  mediaId?: string;
  luma?: number;
}

export interface TemporalAudit {
  id: string;
  shotId: string;
  generationId: string;
  mediaId: string;
  expectedCutsS: number[];
  detectedCutsS: number[];
  cutDriftS: number[];
  durationS: number;
  expectedDurationS: number;
  audio: { present: boolean; silent: boolean; meanVolumeDb?: number | null };
  dialogue: { expectedLines: number; hasAudio: boolean; note?: string };
  samples: TemporalSample[];
  checks: Partial<Record<TemporalFact, { status: ReviewStatus; evidence: string }>>;
  createdAt: string;
}

/** Normalized rectangle in the image (0..1) for a localized edit. */
export interface RepairMask {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Optional feathering in pixels when the provider supports a mask bitmap. */
  feather?: number;
  /** Optional grayscale mask media; providers without mask input ignore it only after validation. */
  mediaId?: string;
  note?: string;
}

export interface ShotRepair {
  generationId: string;
  target: string;
  change: string;
  protect?: string;
  mask?: RepairMask;
}

export interface ShotReview {
  generationId: string;
  checks: Partial<Record<ReviewFact, ReviewStatus>>;
  notes?: string;
}

export interface MotionTrack {
  assetId: string;
  shape: "capsule" | "box" | "door" | "vehicle" | "train";
  sizeM: Vec3;
  keys: { atS: number; positionM: Vec3; yawDeg?: number; visible?: boolean }[];
}

export interface Shot {
  motion?: {
    environment: "scene" | "station" | "panorama" | "sweep" | "plate";
    resourceId?: string;
    frameS: number;
    tracks: MotionTrack[];
  };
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
  /** Optional sequence of location scenes in one continuous shot (a journey through connected rooms). */
  locationJourney?: LocationJourneyStop[];
  /** Optional world-space staging for this shot (anchors resolved against a Project.spatialScenes entry). */
  blocking?: ShotBlocking;
  /** Optional spatial guidance switch; a fresh rendered guide is attached automatically unless mode is "off". */
  spatialGuidance?: ShotSpatialGuidance;
  /** Optional camera azimuth in degrees clockwise from master, for choosing a verified view. */
  cameraAzimuth?: number;
  /** Advanced performance direction and optional motion/expression transfer reference. */
  performance?: PerformanceDirection;
  /** Local temporal QC runs on a finished clip, keyed by generation id. */
  temporalAudits?: Record<string, TemporalAudit>;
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
  useEndFrame?: boolean;
  keyframe?: Generation;
  keyframeVersions: Generation[];
  /** Scene text for the last frame of this shot (the end frame image prompt), in English. */
  endAction?: string;
  /** Final frame of this shot: the video lands on it and the next shot can start from it. */
  endKeyframe?: Generation;
  endKeyframeVersions?: Generation[];
  endKeyframeCandidate?: Generation;
  /** This shot's start frame is the previous shot's final frame. */
  chainFromPrevious?: boolean;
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
  travel?: "left" | "right";
  mover?: string;
  landmark?: string;
  size: ShotSize;
  /** Position, height, distance and movement, in English. */
  camera: string;
  lens?: string;
  /** Seconds; the cuts of a clip add up to its duration. */
  duration: number;
  /** What happens, in English, with timed beats; @mentions allowed. */
  action: string;
  /** Optional per-cut performance direction. */
  performance?: PerformanceDirection;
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

/** The media id the shot's video ends on, or undefined when no final frame is attached. */
export const endFrameOf = (shot: Pick<Shot, "endKeyframe" | "useEndFrame">): string | undefined => shot.useEndFrame === false ? undefined : shot.endKeyframe?.mediaId;

/** The media id the shot's video starts from, or undefined when it is animated from references only. */
export const startFrameOf = (shot: Pick<Shot, "keyframe" | "fromKeyframe">): string | undefined =>
  shot.fromKeyframe === false ? undefined : shot.keyframe?.mediaId;

/** Effective start frame including chaining from the previous shot's final frame. */
export function chainedStartFrameOf(project: Pick<Project, "shots">, shot: Shot): string | undefined {
  if (shot.fromKeyframe === false) return undefined;
  if (shot.chainFromPrevious) {
    const index = project.shots.findIndex((entry) => entry.id === shot.id);
    const previous = index > 0 ? project.shots[index - 1] : undefined;
    if (previous?.endKeyframe?.mediaId) return previous.endKeyframe.mediaId;
  }
  return shot.keyframe?.mediaId;
}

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
  /** A schematic camera-specific guidance render saved from the spatial viewer. Never a canonical reference. */
  spatialGuidance?: SpatialGuidanceMeta;
  /** A cached spatial analysis of a location image (for example estimated relative depth). */
  spatialAnalysis?: SpatialAnalysisMeta;
  /** A room reconstruction run from video/photos by an optional spatial provider (for example AHA-3D). */
  spatialReconstruction?: SpatialReconstructionMeta;
  /** A 3D motion reference clip (depth map or schematic RGB) rendered from the shot's camera path. */
  spatialMotionReference?: SpatialMotionReferenceMeta;
  createdAt: string;
}

/** Distinguishes how a piece of geometry was obtained. Estimated geometry is never verified truth. */
export type SpatialProvenance = "reconstructed" | "estimated" | "manual" | "unobserved";
export type SpatialConfidence = "verified" | "estimated" | "unverified" | "unknown";

export interface SpatialCoordinateSystem {
  handedness: "right";
  right: "+X";
  up: "+Y";
  /** +Z points toward the master camera; the master camera looks along -Z. */
  towardMasterCamera: "+Z";
  units: "m";
  /** Azimuth in degrees clockwise from 0 = looking toward -Z. */
  azimuthZero: "looks toward -Z, clockwise positive";
  origin: { kind: "manual" | "anchor" | "master-camera-ground"; anchorId?: string; note?: string };
}

export type SpatialPrimitiveKind = "box" | "plane" | "cylinder" | "sphere" | "cone" | "landmark" | "mesh-ref";
export type SpatialPrimitiveRole = "ground" | "architecture" | "landmark" | "obstacle" | "backdrop";

/** Lightweight geometry primitive in world metres (x right, y up, z toward the master camera). */
export interface SpatialPrimitive {
  id: string;
  label: string;
  kind: SpatialPrimitiveKind;
  role: SpatialPrimitiveRole;
  centerM: Vec3;
  /** Full extents [width x, height y, depth z] in metres. Landmarks may omit it. */
  sizeM?: Vec3;
  /** Rotation around +Y in degrees; 0 is axis-aligned. */
  rotationYDeg?: number;
  /** Optional display colour (#rrggbb) for recognisable 3D objects; never a photoreal material. */
  color?: string;
  /** Optional preview vertices in world metres for mesh-ref primitives. */
  pointsM?: Vec3[];
  /** Imported mesh media id when a real provider supplies one. */
  mediaId?: string;
  description?: string;
  provenance: SpatialProvenance;
  confidence: SpatialConfidence;
  source?: string;
  /** SpatialView ids or media ids this geometry was observed in. */
  observedFrom?: string[];
}

/** A scene lighting state linked by name to Bible.lightStates. Angles are estimates unless marked verified. */
export interface SpatialLightingState {
  name: string;
  sunAzimuthDeg?: number;
  sunElevationDeg?: number;
  keyColorK?: number;
  ambient?: number;
  provenance: SpatialProvenance;
  confidence: SpatialConfidence;
}

/** Approximate body or object proxy used for framing, collision and occlusion checks. */
export interface SpatialProxy {
  assetId: string;
  shape: "box" | "capsule";
  /** Full dimensions [width, height, depth] in metres. */
  dimensionsM: Vec3;
  provenance: SpatialProvenance;
  confidence: SpatialConfidence;
  note?: string;
}

export interface SpatialGuidanceMeta {
  shotId: string;
  locationId: string;
  kind: "rgb" | "plate" | "depth" | "segmentation" | "placement";
  sceneHash: string;
  cameraHash: string;
  blockingHash: string;
  lightState?: string;
  aspect: string;
  width: number;
  height: number;
  provenance: SpatialProvenance;
  providerId: string;
  legend?: { assetId?: string; label: string; color: string; role: "character" | "prop" | "environment" | "landmark" | "ground" }[];
  note?: string;
}

export interface SpatialAnalysisMeta {
  assetId: string;
  locationId: string;
  kind: "depth";
  providerId: string;
  model?: string;
  provenance: SpatialProvenance;
  confidence: SpatialConfidence;
  limitations: string[];
  sourceMediaId: string;
  cacheKey?: string;
  stats?: { min: number; max: number; mean: number };
}

export interface SpatialReconstructionArtifactRef {
  kind: "blend" | "viewer-html" | "cameras-json" | "glb" | "obj" | "texture" | "other";
  mediaId: string;
  filename: string;
  mime: string;
}

/** Where a location reconstruction came from and which artifacts it produced. Never canonical references. */
export interface SpatialReconstructionRef {
  providerId: string;
  model?: string;
  mode: "minimum" | "full";
  license?: string;
  sourceMediaIds: string[];
  artifacts?: SpatialReconstructionArtifactRef[];
  blendMediaId?: string;
  viewerMediaId?: string;
  generatedAt: string;
  limitations?: string[];
}

/** A free schematic clip rendered along the shot camera path: depth map or colour blocking guide. */
export interface SpatialMotionReferenceMeta {
  markers?: { label: string; assetId: string }[];
  shotId: string;
  locationId: string;
  kind: "depth" | "rgb";
  format: "mp4";
  durationS: number;
  fps: number;
  width: number;
  height: number;
  sceneHash: string;
  cameraHash: string;
  blockingHash: string;
  lightState?: string;
  aspect: string;
  provenance: SpatialProvenance;
  providerId: string;
  note?: string;
}

export interface SpatialReconstructionMeta extends SpatialReconstructionRef {
  assetId: string;
  locationId: string;
  provenance: SpatialProvenance;
  confidence: SpatialConfidence;
  cacheKey?: string;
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

export type Vec3 = [number, number, number];

/**
 * Named place in a lightweight location plan, in metres.
 * Canonical world convention: +x screen-right in the master view, +y up, +z toward
 * the master camera (the master camera looks along -z).
 */
export interface SpatialAnchor {
  id: string;
  label: string;
  positionM: Vec3;
  description?: string;
  /** How this anchor was obtained. Legacy anchors without it are treated as estimated/unverified. */
  provenance?: SpatialProvenance;
  confidence?: SpatialConfidence;
  source?: string;
}

/** A reusable virtual camera position in the location plan. */
export interface VirtualCamera {
  id: string;
  name: string;
  positionM: Vec3;
  targetM: Vec3;
  focalLengthMm?: number;
  sensorWidthMm?: number;
  rollDeg?: number;
}

export interface CameraPathKeyframe {
  atS: number;
  positionM: Vec3;
  targetM: Vec3;
  focalLengthMm?: number;
}

/** One location placed in a continuous multi-location shot; offset is metres in the shared world. */
export interface LocationJourneyStop {
  assetId: string;
  offsetM: Vec3;
  rotationYDeg?: number;
}

export interface ShotCameraIntent {
  cameraId?: string;
  positionM?: Vec3;
  targetM?: Vec3;
  focalLengthMm?: number;
  sensorWidthMm?: number;
  rollDeg?: number;
  path?: CameraPathKeyframe[];
}

/**
 * Persistent lightweight spatial representation of a location. It is a plan,
 * proxy-geometry and camera contract, not a photogrammetric reconstruction.
 * Every piece of geometry carries provenance and confidence.
 */
export interface SpatialScene {
  schemaVersion?: 2;
  assetId: string;
  coordinateSystem?: SpatialCoordinateSystem;
  anchors: SpatialAnchor[];
  geometry?: SpatialPrimitive[];
  lightingStates?: SpatialLightingState[];
  subjects?: SpatialProxy[];
  cameras?: VirtualCamera[];
  unobserved?: { id: string; label: string; reason: string }[];
  provider?: { id: string; model?: string; license?: string; mode: "proxy" | "local" | "external"; generatedAt: string };
  /** Present when the scene came from a room reconstruction provider (AHA-3D or another); points at its artifacts. */
  reconstruction?: SpatialReconstructionRef;
  notes?: string;
  updatedAt?: string;
}

export interface BlockingPose {
  assetId: string;
  anchorId?: string;
  positionM?: Vec3;
  /** Facing direction in world space, or a short English note when geometry is unknown. */
  facing?: Vec3 | string;
  /** Body yaw around +Y in degrees (0 = looking toward -Z). Ignored when facing is a vector. */
  yawDeg?: number;
  pose?: "standing" | "sitting" | "lying";
  /** What this entity looks at: an assetId, an anchor id, "camera" or "off-screen". */
  lookAt?: string;
}

export interface ShotBlocking {
  /** Starting positions for the opening frame; after drives end states and physical travel checks. */
  before?: BlockingPose[];
  after?: BlockingPose[];
  camera?: ShotCameraIntent;
}

/** Per-shot switch for spatial guidance. "auto" (default when a fresh guide exists) or "off". */
export interface ShotSpatialGuidance {
  mode?: "auto" | "off";
  /** Explicit guidance resource; when absent the latest fresh guidance for the shot is used. */
  resourceId?: string;
}

export interface PerformanceBeat {
  atS: number;
  action: string;
  gesture?: string;
  gaze?: string;
  expression?: string;
}

/**
 * Performance transfer: a reference video that governs motion and/or expression
 * only, never identity or wardrobe (mirrors the voice sheet scope).
 */
export interface PerformanceTransfer {
  mediaId: string;
  govern: "motion" | "expression" | "motion+expression";
  preserveIdentity: boolean;
}

export interface PerformanceDirection {
  style?: string;
  entryPose?: string;
  exitPose?: string;
  beats?: PerformanceBeat[];
  transfer?: PerformanceTransfer;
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
  /** Lightweight location plans and reusable virtual cameras. */
  spatialScenes?: SpatialScene[];
  /** Human-labelled pairs used to measure judge calibration locally. */
  calibration?: CalibrationObservation[];
  /** Last local transition analysis between consecutive clips. */
  temporalTransitions?: TransitionAudit[];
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

/** Local transition check between two finished clips (frame statistics, not photogrammetry). */
export interface TransitionAudit {
  fromShotId: string;
  toShotId: string;
  fromMediaId: string;
  toMediaId: string;
  lumaDiff: number;
  rgbDiff: number;
  issues: string[];
  createdAt: string;
}

export interface Library {
  assets: Asset[];
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  imageModel: "bytedance/seedream-5-5",
  videoModel: "bytedance/seedance-2-5",
  aspect: "16:9",
  videoResolution: "720p",
  draft: true,
};

export const EMPTY_BIBLE: Bible = { logline: "", look: "", light: "", geography: "", rules: [], forbidden: [] };
