import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { useAngleAsReverse } from "@/lib/generation/sweep";

/** Use one angle of the sweep as the location's reverse plate. */
export async function POST(req: Request, { params }: Ctx<{ assetId: string }>) {
  return handle(async () => {
    const { assetId } = await params;
    const { mediaId } = z.object({ mediaId: z.string() }).parse(await req.json());
    await useAngleAsReverse(assetId, mediaId);
    return { ok: true };
  });
}
