import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { SpatialConfidenceInput, SpatialPrimitiveInput, SpatialProvenanceInput } from "@/lib/http/schemas";
import { registerSpatialView, renderSpatialProxy, saveSpatialScene, verifySpatialView } from "@/lib/generation/spatial";

const Vec3 = z.tuple([z.number().min(-500).max(500), z.number().min(-50).max(500), z.number().min(-500).max(500)]);
const Body = z.union([
  z.object({ id: z.string(), verified: z.boolean() }),
  z.object({
    assetId: z.string(), mediaId: z.string(), name: z.string().trim().min(1).max(80),
    view: z.enum(["master", "reverse"]), landmarks: z.string().trim().min(1).max(500),
    light: z.string().optional(), azimuth: z.number().min(0).lt(360).optional(), verified: z.literal(false),
  }),
  z.object({
    action: z.literal("scene"),
    assetId: z.string(),
    anchors: z.array(z.object({
      id: z.string().trim().min(1).max(60), label: z.string().trim().min(1).max(80), positionM: Vec3,
      description: z.string().max(300).optional(), provenance: SpatialProvenanceInput.optional(),
      confidence: SpatialConfidenceInput.optional(), source: z.string().max(120).optional(),
    })).max(60),
    cameras: z.array(z.object({
      id: z.string().trim().min(1).max(60), name: z.string().trim().min(1).max(80), positionM: Vec3, targetM: Vec3,
      focalLengthMm: z.number().min(4).max(1000).optional(), sensorWidthMm: z.number().min(4).max(100).optional(),
      rollDeg: z.number().min(-180).max(180).optional(),
    })).max(30).optional(),
    geometry: z.array(SpatialPrimitiveInput).max(200).optional(),
    lightingStates: z.array(z.object({
      name: z.string().trim().min(1).max(80), sunAzimuthDeg: z.number().min(0).lt(360).optional(),
      sunElevationDeg: z.number().min(-90).max(90).optional(), keyColorK: z.number().min(1000).max(20000).optional(),
      ambient: z.number().min(0).max(4).optional(), provenance: SpatialProvenanceInput, confidence: SpatialConfidenceInput,
    })).max(20).optional(),
    subjects: z.array(z.object({
      assetId: z.string(), shape: z.enum(["box", "capsule"]), dimensionsM: z.tuple([z.number().gt(0).max(300), z.number().gt(0).max(300), z.number().gt(0).max(300)]),
      provenance: SpatialProvenanceInput, confidence: SpatialConfidenceInput, note: z.string().max(300).optional(),
    })).max(60).optional(),
    unobserved: z.array(z.object({ id: z.string().trim().min(1).max(60), label: z.string().trim().min(1).max(100), reason: z.string().max(400) })).max(20).optional(),
    coordinateSystem: z.object({
      handedness: z.literal("right"), right: z.literal("+X"), up: z.literal("+Y"), towardMasterCamera: z.literal("+Z"),
      units: z.literal("m"), azimuthZero: z.literal("looks toward -Z, clockwise positive"),
      origin: z.object({ kind: z.enum(["manual", "anchor", "master-camera-ground"]), anchorId: z.string().optional(), note: z.string().max(300).optional() }),
    }).optional(),
    provider: z.object({ id: z.string(), model: z.string().optional(), license: z.string().optional(), mode: z.enum(["proxy", "local", "external"]), generatedAt: z.string() }).optional(),
    notes: z.string().max(1000).optional(),
  }),
  z.object({ action: z.literal("render"), shotId: z.string() }),
]);
export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const body = Body.parse(await req.json());
    const { id } = await params;
    if ("action" in body) return body.action === "render" ? renderSpatialProxy(id, body.shotId) : saveSpatialScene(id, body as Parameters<typeof saveSpatialScene>[1]);
    return "id" in body ? verifySpatialView(id, body.id, body.verified) : registerSpatialView(id, body);
  });
}
