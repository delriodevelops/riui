import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { saveSpatialGuidance } from "@/lib/generation/spatial";

const LegendEntry = z.object({
  assetId: z.string().optional(),
  label: z.string().max(80),
  color: z.string().max(24),
  role: z.enum(["character", "prop", "environment", "landmark", "ground"]),
});

const Body = z.object({
  shotId: z.string().min(1),
  kind: z.enum(["rgb", "plate", "depth", "segmentation", "placement"]),
  dataUrl: z.string().min(32).max(16 * 1024 * 1024),
  width: z.number().int().min(32).max(4096),
  height: z.number().int().min(32).max(2048),
  legend: z.array(LegendEntry).max(80).optional(),
  note: z.string().max(300).optional(),
});

/** Save a schematic guidance render produced by the optional local Three.js view. Free, no generation call. */
export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => saveSpatialGuidance((await params).id, Body.parse(await req.json())));
}
