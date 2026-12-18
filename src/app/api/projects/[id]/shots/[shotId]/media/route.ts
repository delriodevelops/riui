import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { attachUpload, useVersion } from "@/lib/generation/service";

/** Pick a previous version (generationId) or attach an uploaded file (mediaId) as keyframe or video. */
export async function POST(req: Request, { params }: Ctx<{ id: string; shotId: string }>) {
  return handle(async () => {
    const { id, shotId } = await params;
    const body = z.object({ slot: z.enum(["keyframe", "video"]), generationId: z.string().optional(), mediaId: z.string().optional() }).parse(await req.json());
    if (body.generationId) return useVersion(id, shotId, body.slot, body.generationId);
    if (body.mediaId) return attachUpload(id, shotId, body.slot, body.mediaId);
    throw new Error("Falta generationId o mediaId");
  });
}
