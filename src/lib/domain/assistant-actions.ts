/**
 * The auditable unit of assistant work. These types are shared by the server
 * and the interface; they contain no execution logic.
 */

export type AssistantActionStatus =
  | "proposed"
  | "pending"
  | "executed"
  | "verified"
  | "failed"
  | "discarded"
  | "expired";

export type AssistantActionRisk = "routine" | "significant";
export type AssistantActionActor = "assistant" | "mcp" | "user";
export type PromptSlot = "set" | "keyframe" | "endframe" | "video";

export interface ActionFieldDiff {
  /** Stable field path inside the entity, e.g. "bible.look", "dialogue", "action". */
  path: string;
  label: string;
  change: "added" | "changed" | "removed" | "moved";
  before?: unknown;
  after?: unknown;
}

export interface ActionEntityDiff {
  scope: "project" | "bible" | "script" | "shot" | "asset" | "resource" | "spatial" | "order";
  entityId?: string;
  label: string;
  operation: "create" | "update" | "delete" | "move";
  fields: ActionFieldDiff[];
}

/** Spatial provenance summary for one changed location scene. Estimated is never presented as verified. */
export interface ActionSpatialSceneSummary {
  assetId: string;
  label: string;
  /** Declared = manual or verified reconstruction; estimated = inferred/proxy; mixed = both. */
  provenance: "none" | "estimated" | "declared" | "mixed";
  confidence: "unknown" | "unverified" | "estimated" | "verified" | "mixed";
  declaredPrimitives: number;
  estimatedPrimitives: number;
  unobserved: number;
  warnings: string[];
}

/** How a spatial change affects optional schematic guidance for one shot. */
export interface ActionSpatialGuidanceEffect {
  projectId: string;
  shotId: string;
  status: "fresh" | "stale" | "missing" | "no-camera" | "no-location" | "off";
  previousStatus?: string;
  resourceId?: string;
  reason?: string;
}

export interface ActionSpatialImpact {
  scenes: ActionSpatialSceneSummary[];
  guidance: ActionSpatialGuidanceEffect[];
  /** Shots whose spatial staging/guidance changed, even when no compiled prompt changed. */
  affectedShotIds: string[];
  summary?: string;
}

export interface ActionCheck {
  rule: string;
  severity: "info" | "warning" | "error";
  message: string;
  source?: string;
  shotId?: string;
  /** The text that triggered the check, if any. */
  match?: string;
}

export interface ActionPromptChange {
  /** Project whose compiled prompt changed (the open project or another sharing an asset). */
  projectId?: string;
  shotId: string;
  slot: PromptSlot;
  changed: boolean;
  beforeHash: string;
  afterHash: string;
  beforeChars?: number;
  afterChars?: number;
  /** Bounded deterministic excerpts of the compiled prompt before and after. */
  beforeExcerpt?: string;
  afterExcerpt?: string;
  /** Bounded deterministic line diff (prefixes: "  ", "- ", "+ "). */
  diff?: string;
  beforeRefs?: string[];
  afterRefs?: string[];
  refsChanged?: boolean;
  /** Prompt provenance trace hashes and status changes, not a claim of visual success. */
  beforeTraceHash?: string;
  afterTraceHash?: string;
  traceChanged?: boolean;
  traceChanges?: string[];
  error?: string;
}

export interface ActionStaleGeneration {
  shotId: string;
  generationId: string;
  slot: PromptSlot;
  /** Whether the result was current before this change and is no longer current. */
  status: "stale" | "unknown";
}

export interface ActionImpact {
  affectedShotIds: string[];
  affectedProjectIds: string[];
  affectedProjects: { id: string; name: string }[];
  promptChanges: ActionPromptChange[];
  staleGenerations: ActionStaleGeneration[];
  /** Spatial provenance, confidence and guidance dependencies; present when a spatial input changed. */
  spatial?: ActionSpatialImpact;
  summary: string;
}

export interface ActionContextRead {
  label: string;
  entityType?: "project" | "asset" | "shot" | "resource" | "library" | "bible" | "context";
  entityId?: string;
  fields?: string[];
  detail?: string;
}

export interface ActionSkillEvidence {
  id: string;
  sha256: string;
  /** How the skill reached the turn. */
  trigger: "auto" | "tool" | "validation";
  /** Who used it. A loaded skill is not proof that an instruction was followed. */
  loadedInto: "assistant" | "validation" | "both";
  /** True only when the skill text was actually loaded into the model or returned by read_skill. */
  consulted?: boolean;
  /** True when routing or validation selected the skill as relevant to this task. */
  relevant?: boolean;
  sections?: string[];
  /** Characters actually exposed to the model (bounded). */
  chars?: number;
  /** Full skill length before any bound/truncation. */
  fullChars?: number;
  /** True when the model saw only a truncated part of the skill. */
  truncated?: boolean;
  /** Real layers that ran for this action (compiler, linter, server validation), never a claim the model obeyed. */
  enforcedBy?: string[];
}

export interface ActionEvidence {
  contextHash?: string;
  libraryHash?: string;
  context: ActionContextRead[];
  skills: ActionSkillEvidence[];
  /** Optional server-authored notes that are not claims of compliance. */
  notes?: string[];
}

export interface ActionVerificationCheck {
  label: string;
  ok: boolean;
  detail?: string;
}

export interface ActionVerification {
  at: string;
  ok: boolean;
  checks: ActionVerificationCheck[];
  mismatches?: { path: string; expected?: unknown; actual?: unknown }[];
}

export interface ActionToolRecord {
  id: string;
  tool: string;
  ok: boolean;
  at: string;
  durationMs?: number;
  args?: unknown;
  /** A short summary or error, never API keys. */
  result?: unknown;
  error?: string;
  simulated?: boolean;
}

export interface ActionHistoryEntry {
  status: AssistantActionStatus;
  at: string;
  note?: string;
}

export type ActionPatchScope = "project" | "shot" | "asset" | "shots-order" | "assets-order";

/**
 * A reversible patch over named workspace slots. Applying it never reruns the
 * language model or a tool: it writes exactly the values that were previewed.
 */
export interface ActionPatchSlot {
  scope: ActionPatchScope;
  /** Project field name, or entity id for shots and assets. */
  key?: string;
  before?: unknown;
  after?: unknown;
  beforeExists: boolean;
  afterExists: boolean;
}

export interface ActionPatch {
  slots: ActionPatchSlot[];
}

export interface AssistantAction {
  id: string;
  projectId: string;
  createdAt: string;
  updatedAt: string;
  actor: AssistantActionActor;
  tool: string;
  title: string;
  request?: string;
  status: AssistantActionStatus;
  risk: AssistantActionRisk;
  riskReasons: string[];
  changes: ActionEntityDiff[];
  patch: ActionPatch;
  checks: ActionCheck[];
  impact: ActionImpact;
  evidence: ActionEvidence;
  verification?: ActionVerification;
  error?: string;
  conflict?: boolean;
  history: ActionHistoryEntry[];
  tools: ActionToolRecord[];
  undoOf?: string;
  undoneBy?: string;
  /** True when the requested state already matched and nothing was written. */
  noop?: boolean;
  appliedAt?: string;
  verifiedAt?: string;
  confirmedAt?: string;
  expiredAt?: string;
}

/** Maximum durable actions kept per project. Older entries are dropped. */
export const MAX_ACTIONS_PER_PROJECT = 200;
