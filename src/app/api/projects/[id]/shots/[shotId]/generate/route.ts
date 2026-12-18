import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { startShotGeneration } from "@/lib/generation/service";

/** Spends credits: only ever called from an explicit user action showing the estimated cost. */
export async function POST(req: Request, { params }: Ctx<{ id: string; shotId: string }>) {
  return handle(async () => {
    const { id, shotId } = await params;
    const body = z.object({ slot: z.enum(["set", "keyframe", "video"]), model: z.string().optional(), promptOverride: z.string().optional() }).parse(await req.json());
    return startShotGeneration({ projectId: id, shotId, ...body });
  });
}
