import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { renderSpatialMotionReference } from "@/lib/generation/spatial";

const Body = z.object({
  shotId: z.string().min(1),
  kind: z.enum(["depth", "rgb", "both"]).optional(),
  fps: z.number().int().min(4).max(30).optional(),
  width: z.number().int().min(320).max(1920).optional(),
});

/** Free, local: render an MP4 motion reference (depth map and/or colour blocking) from the shot's 3D scene. */
export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const body = Body.parse(await req.json());
    return renderSpatialMotionReference((await params).id, body.shotId, body);
  });
}
