import { z } from "zod";
import { REVIEW_FACTS, SHOT_SIZES, type ShotSize } from "@/lib/domain/types";

import { STATE_FIELDS } from "@/lib/domain/continuity";

export const STATE_EVENT_PROPERTIES = {
  entityId: { type: "string", description: "Asset ID or @slug." },
  beat: { type: "string", enum: ["before", "during", "after"] },
  cut: { type: "integer", minimum: 1, maximum: 14, description: "Optional cut number within the clip, starting at 1. Without it, the event applies to the whole clip." },
  field: { type: "string", enum: STATE_FIELDS, description: "appearance selects an approved visual variant by ID; never use wardrobe prose here. holder is a character. location is a place. container is a prop that contains another prop." },
  expected: { type: ["string", "null"], description: "Known prior value. Omit when unknown." },
  next: { type: ["string", "null"], description: "For holder/location/container use an asset ID or @slug. Null holder means no one holds it; null container means it is no longer inside a prop. For character placement, describe a concise world position relative to fixed landmarks. For prop placement, describe its physical support and visible contact. Null prop placement means add it with the cast instead of building it into the set. Record changes at the actual beat, with evidence." },
  evidence: { type: "string", description: "Brief script excerpt supporting the change." },
};

export const STATE_EVENT_TOOL = { type: "array", items: { type: "object", required: ["entityId", "beat", "field", "next", "evidence"], properties: STATE_EVENT_PROPERTIES } };

export const StateEventInput = z.object({
  entityId: z.string().min(1),
  beat: z.enum(["before", "during", "after"]),
  cut: z.number().int().min(1).max(14).optional(),
  field: z.enum(STATE_FIELDS),
  expected: z.string().nullable().optional(),
  next: z.string().nullable(),
  evidence: z.string().trim().min(1),
});

const sizes = SHOT_SIZES.map((s) => s.id) as [ShotSize, ...ShotSize[]];

export const CutInput = z.object({
  size: z.enum(sizes), camera: z.string(), lens: z.string().optional(),
  travel: z.enum(["left", "right"]).optional(), mover: z.string().optional(), landmark: z.string().optional(),
  duration: z.number().min(0.5).max(30), action: z.string(),
});

export const BiblePatch = z
  .object({
    logline: z.string(),
    look: z.string(),
    light: z.string(),
    lightStates: z.array(z.object({ name: z.string(), light: z.string(), transition: z.boolean().optional() })),
    geography: z.string(),
    rules: z.array(z.string()),
    forbidden: z.array(z.string()),
  })
  .partial();

export const SettingsPatch = z
  .object({
    imageModel: z.string(),
    videoModel: z.string(),
    aspect: z.enum(["16:9", "2.35:1", "9:16", "1:1", "4:3"]),
    videoResolution: z.enum(["480p", "720p", "1080p"]),
    draft: z.boolean(),
    voiceSheets: z.boolean(),
  })
  .partial();

export const ProjectPatch = z
  .object({ name: z.string().min(1), script: z.string(), bible: BiblePatch, settings: SettingsPatch, assetIds: z.array(z.string()) })
  .partial();

const Slug = z.string().trim().toLowerCase();

const Vec3Input = z.tuple([z.number().min(-500).max(500), z.number().min(-50).max(500), z.number().min(-500).max(500)]);

export const RepairMaskInput = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().gt(0).max(1),
  height: z.number().gt(0).max(1),
  feather: z.number().min(0).max(200).optional(),
  mediaId: z.string().optional(),
  note: z.string().max(300).optional(),
}).refine((mask) => mask.x + mask.width <= 1.0001 && mask.y + mask.height <= 1.0001, { message: "La máscara debe quedar dentro de la imagen." });

export const ShotRepairInput = z.object({
  generationId: z.string(),
  target: z.string().trim().min(1).max(400),
  change: z.string().trim().min(1).max(1000),
  protect: z.string().trim().max(800).optional(),
  mask: RepairMaskInput.optional(),
});

const PerformanceInput = z.object({
  style: z.string().max(800).optional(),
  entryPose: z.string().max(500).optional(),
  exitPose: z.string().max(500).optional(),
  beats: z.array(z.object({
    atS: z.number().min(0).max(60), action: z.string().trim().min(1).max(600),
    gesture: z.string().max(300).optional(), gaze: z.string().max(300).optional(), expression: z.string().max(300).optional(),
  })).max(20).optional(),
  transfer: z.object({ mediaId: z.string(), govern: z.enum(["motion", "expression", "motion+expression"]), preserveIdentity: z.boolean() }).optional(),
});

export const BlockingPoseInput = z.object({
  assetId: z.string(),
  anchorId: z.string().optional(),
  positionM: Vec3Input.optional(),
  facing: z.union([Vec3Input, z.string().max(200)]).optional(),
  yawDeg: z.number().min(-360).max(360).optional(),
  pose: z.enum(["standing", "sitting", "lying"]).optional(),
  lookAt: z.string().max(120).optional(),
});

export const CameraPathKeyframeInput = z.object({
  atS: z.number().min(0).max(120),
  positionM: Vec3Input,
  targetM: Vec3Input,
  focalLengthMm: z.number().min(4).max(1000).optional(),
});

export const LocationJourneyStopInput = z.object({
  assetId: z.string().min(1),
  offsetM: Vec3Input,
  rotationYDeg: z.number().min(-360).max(360).optional(),
});

export const ShotBlockingInput = z.object({
  before: z.array(BlockingPoseInput).max(40).optional(),
  after: z.array(BlockingPoseInput).max(40).optional(),
  camera: z.object({
    cameraId: z.string().optional(), positionM: Vec3Input.optional(), targetM: Vec3Input.optional(),
    focalLengthMm: z.number().min(4).max(1000).optional(),
    sensorWidthMm: z.number().min(4).max(100).optional(),
    rollDeg: z.number().min(-180).max(180).optional(),
    path: z.array(CameraPathKeyframeInput).max(24).optional(),
  }).optional(),
});

export const ShotPatch = z
  .object({
    slug: Slug,
    title: z.string(),
    size: z.enum(sizes),
    description: z.string(),
    action: z.string(),
    camera: z.string(),
    lens: z.string(),
    duration: z.number().min(1).max(60),
    assetIds: z.array(z.string()),
    view: z.string(),
    lightState: z.string(),
    propStates: z.record(z.string(), z.string()),
    endStates: z.record(z.string(), z.string()),
    stateEvents: z.array(StateEventInput).max(40),
    resetContinuity: z.boolean(),
    cameraViewId: z.string().nullable(),
    locationJourney: z.array(LocationJourneyStopInput).max(12),
    axisSide: z.enum(["A", "B", "on-axis"]).nullable(),
    axisReason: z.string().max(800),
    stillBeat: z.enum(["before", "during", "after"]),
    stillAction: z.string(),
    blocking: ShotBlockingInput,
    spatialGuidance: z.object({ mode: z.enum(["auto", "off"]).optional(), resourceId: z.string().optional() }).optional(),
    cameraAzimuth: z.number().min(0).lt(360),
    performance: PerformanceInput,
    dialogue: z.array(z.object({ assetId: z.string(), line: z.string(), delivery: z.string().optional(), audioMediaId: z.string().optional() })),
    editOf: z.string().nullable(),
    fromKeyframe: z.boolean(),
    useEndFrame: z.boolean(),
    endAction: z.string(),
    chainFromPrevious: z.boolean(),
    cuts: z.array(CutInput.extend({ performance: PerformanceInput.optional() })).max(14),
    notes: z.string(),
    approved: z.boolean(),
    setApproved: z.boolean(),
    review: z.object({ generationId: z.string(), checks: z.partialRecord(z.enum(REVIEW_FACTS), z.enum(["pass", "fail", "unknown", "not-visible"])), notes: z.string().max(2000).optional() }),
  })
  .partial();

export const ResourcePatch = z.object({ slug: Slug, name: z.string().min(1), note: z.string() }).partial();

export const SpatialProvenanceInput = z.enum(["reconstructed", "estimated", "manual", "unobserved"]);
export const SpatialConfidenceInput = z.enum(["verified", "estimated", "unverified", "unknown"]);

export const SpatialPrimitiveInput = z.object({
  id: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(100),
  kind: z.enum(["box", "plane", "cylinder", "sphere", "cone", "landmark", "mesh-ref"]),
  role: z.enum(["ground", "architecture", "landmark", "obstacle", "backdrop"]),
  centerM: Vec3Input,
  sizeM: z.tuple([z.number().gt(0).max(500), z.number().gt(0).max(500), z.number().gt(0).max(500)]).optional(),
  rotationYDeg: z.number().min(-360).max(360).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  pointsM: z.array(Vec3Input).max(200).optional(),
  mediaId: z.string().optional(),
  description: z.string().max(300).optional(),
  provenance: SpatialProvenanceInput,
  confidence: SpatialConfidenceInput,
  source: z.string().max(120).optional(),
  observedFrom: z.array(z.string().max(80)).max(30).optional(),
});

export const AssetPatch = z
  .object({
    kind: z.enum(["character", "location", "prop", "style"]),
    name: z.string().min(1),
    slug: Slug,
    handle: z.string(),
    description: z.string(),
    locks: z.array(z.string()),
    scale: z.string(),
    clockTime: z.string().max(80),
    tags: z.array(z.string()),
    dentalReference: z.enum(["closed", "slightly-parted"]),
    refs: z.array(z.object({ role: z.enum(["face", "outfit", "sheet", "plate", "reverse", "object", "style", "sweep"]), mediaId: z.string(), view: z.string().optional(), light: z.string().optional(), derivedFrom: z.string().optional() })),
    voice: z
      .object({ provider: z.string(), voiceId: z.string().optional(), design: z.string(), sample: z.string(), clipMediaId: z.string().optional(), videoMediaId: z.string().optional(), sheetVideoMediaId: z.string().optional() })
      .nullable(),
  })
  .partial();
