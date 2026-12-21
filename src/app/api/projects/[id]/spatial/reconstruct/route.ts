import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { reconstructLocation } from "@/lib/generation/spatial";

const Body = z.object({
  assetId: z.string().min(1),
  sourceMediaIds: z.array(z.string().min(1)).max(60).optional(),
  providerId: z.string().min(1).max(60).optional(),
  mode: z.enum(["minimum", "full"]).optional(),
  rounds: z.number().int().min(0).max(8).optional(),
  shellStage: z.boolean().optional(),
});

/**
 * Optional room reconstruction (AHA-3D bridge or its contract mock). Free:
 * runs on the user's own machine or simulated; imports geometry, cameras and
 * artifacts into the location's spatial scene. Never spends generation credits.
 */
export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => reconstructLocation((await params).id, Body.parse(await req.json())));
}
