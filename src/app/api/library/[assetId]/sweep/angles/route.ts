import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { extractSweepAngles } from "@/lib/generation/sweep";

/** Take the angle plates (every 45°) from the sweep as @-mentionable resources of the project. Free: ffmpeg only. */
export async function POST(req: Request, { params }: Ctx<{ assetId: string }>) {
  return handle(async () => {
    const { assetId } = await params;
    const { projectId, angles, marks } = z
      .object({
        projectId: z.string(),
        angles: z.array(z.number().min(0).max(359)).max(24).optional(),
        // When the pan was uneven: the second where each filmed angle really appears.
        marks: z.array(z.object({ angle: z.number().min(0).max(359), second: z.number().min(0).max(60) })).max(24).optional(),
      })
      .parse(await req.json());
    return { resources: await extractSweepAngles(projectId, assetId, angles, marks) };
  });
}
