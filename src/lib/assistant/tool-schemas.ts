import { z } from "zod";
import { SHOT_SIZES } from "@/lib/domain/types";
import { CutInput, LocationJourneyStopInput, ShotBlockingInput, StateEventInput } from "@/lib/http/schemas";

const Vec3 = z.tuple([z.number().min(-500).max(500), z.number().min(-50).max(500), z.number().min(-500).max(500)]);

/** Pure data inputs the assistant can edit on a shot. Existing provenance rules live in the spatial modules. */
export const SpatialGuidanceInput = z.object({
  mode: z.enum(["auto", "off"]).optional(),
  resourceId: z.string().optional(),
});

/** Shared Zod validation for the shot fields the assistant and MCP may edit. */
export const ShotInput = z
  .object({
    title: z.string(),
    size: z.enum(SHOT_SIZES.map((s) => s.id) as [string, ...string[]]),
    description: z.string(),
    action: z.string(),
    camera: z.string(),
    lens: z.string(),
    duration: z.number().min(1).max(60),
    assetIds: z.array(z.string()),
    view: z.string(),
    lightState: z.string(),
    fromKeyframe: z.boolean(),
    useEndFrame: z.boolean(),
    endAction: z.string(),
    chainFromPrevious: z.boolean(),
    cuts: z.array(CutInput).max(14),
    propStates: z.record(z.string(), z.string()),
    endStates: z.record(z.string(), z.string()),
    stateEvents: z.array(StateEventInput).max(40),
    resetContinuity: z.boolean(),
    stillBeat: z.enum(["before", "during", "after"]),
    stillAction: z.string(),
    dialogue: z.array(z.object({ assetId: z.string(), line: z.string(), delivery: z.string().optional() })),
    notes: z.string(),
    blocking: ShotBlockingInput,
    locationJourney: z.array(LocationJourneyStopInput).max(12),
    spatialGuidance: SpatialGuidanceInput,
    cameraViewId: z.string().nullable(),
    cameraAzimuth: z.number().min(0).lt(360),
    axisSide: z.enum(["A", "B", "on-axis"]).nullable(),
    axisReason: z.string(),
  })
  .partial();

/** The assistant may declare manual/estimated geometry, never claim a verified reconstruction. */
export const ASSISTANT_SPATIAL_PROVENANCE = ["estimated", "manual", "unobserved"] as const;
export const ASSISTANT_SPATIAL_CONFIDENCE = ["estimated", "unverified", "unknown"] as const;

export const AssistantSpatialPrimitiveInput = z.object({
  id: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(100),
  kind: z.enum(["box", "plane", "cylinder", "sphere", "cone", "landmark", "mesh-ref"]),
  role: z.enum(["ground", "architecture", "landmark", "obstacle", "backdrop"]),
  centerM: Vec3,
  sizeM: z.tuple([z.number().gt(0).max(500), z.number().gt(0).max(500), z.number().gt(0).max(500)]).optional(),
  rotationYDeg: z.number().min(-360).max(360).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  pointsM: z.array(Vec3).max(200).optional(),
  mediaId: z.string().optional(),
  description: z.string().max(300).optional(),
  provenance: z.enum(ASSISTANT_SPATIAL_PROVENANCE),
  confidence: z.enum(ASSISTANT_SPATIAL_CONFIDENCE),
  source: z.string().max(120).optional(),
  observedFrom: z.array(z.string().max(80)).max(30).optional(),
});

const AnchorInput = z.object({
  id: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(80),
  positionM: Vec3,
  description: z.string().max(300).optional(),
  provenance: z.enum(ASSISTANT_SPATIAL_PROVENANCE).optional(),
  confidence: z.enum(ASSISTANT_SPATIAL_CONFIDENCE).optional(),
  source: z.string().max(120).optional(),
});

const CameraInput = z.object({
  id: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(80),
  positionM: Vec3,
  targetM: Vec3,
  focalLengthMm: z.number().min(4).max(1000).optional(),
  sensorWidthMm: z.number().min(4).max(100).optional(),
  rollDeg: z.number().min(-180).max(180).optional(),
});

const LightingStateInput = z.object({
  name: z.string().trim().min(1).max(80),
  sunAzimuthDeg: z.number().min(0).lt(360).optional(),
  sunElevationDeg: z.number().min(-90).max(90).optional(),
  keyColorK: z.number().min(1000).max(20000).optional(),
  ambient: z.number().min(0).max(4).optional(),
  provenance: z.enum(ASSISTANT_SPATIAL_PROVENANCE),
  confidence: z.enum(ASSISTANT_SPATIAL_CONFIDENCE),
});

const SubjectInput = z.object({
  assetId: z.string(),
  shape: z.enum(["box", "capsule"]),
  dimensionsM: z.tuple([z.number().gt(0).max(300), z.number().gt(0).max(300), z.number().gt(0).max(300)]),
  provenance: z.enum(ASSISTANT_SPATIAL_PROVENANCE),
  confidence: z.enum(ASSISTANT_SPATIAL_CONFIDENCE),
  note: z.string().max(300).optional(),
});

const UnobservedInput = z.object({
  id: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(100),
  reason: z.string().max(400),
});

const CoordinateSystemInput = z.object({
  handedness: z.literal("right"),
  right: z.literal("+X"),
  up: z.literal("+Y"),
  towardMasterCamera: z.literal("+Z"),
  units: z.literal("m"),
  azimuthZero: z.literal("looks toward -Z, clockwise positive"),
  origin: z.object({
    kind: z.enum(["manual", "anchor", "master-camera-ground"]),
    anchorId: z.string().optional(),
    note: z.string().max(300).optional(),
  }),
});

/** High-level brief: the assistant describes rooms and props, the builder creates the 3D set and shot. */
export const WalkthroughBriefInput = z.object({
  title: z.string().trim().min(1).max(120),
  durationS: z.number().min(4).max(30).optional(),
  character: z.object({
    name: z.string().trim().min(1).max(80),
    handle: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().min(1).max(600).optional(),
  }),
  rooms: z.array(z.object({
    name: z.string().trim().min(1).max(80),
    theme: z.string().trim().max(300).optional(),
    props: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    light: z.string().trim().max(300).optional(),
  })).min(1).max(6),
  style: z.string().trim().max(600).optional(),
  notes: z.string().trim().max(600).optional(),
});

/** Partial mutation of the spatial scene of one location asset. */
export const SpatialSceneMutationInput = z
  .object({
    assetId: z.string().min(1),
    anchors: z.array(AnchorInput).max(60),
    cameras: z.array(CameraInput).max(30),
    geometry: z.array(AssistantSpatialPrimitiveInput).max(200),
    lightingStates: z.array(LightingStateInput).max(20),
    subjects: z.array(SubjectInput).max(60),
    unobserved: z.array(UnobservedInput).max(20),
    coordinateSystem: CoordinateSystemInput,
    notes: z.string().max(1000),
  })
  .partial()
  .required({ assetId: true });
