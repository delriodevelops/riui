import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { attachUpload, useVersion } from "@/lib/generation/service";
import { BadRequest } from "@/lib/store/store";

/** Pick a previous version or attach an uploaded file to one of the shot's stages. */
export async function POST(req: Request, { params }: Ctx<{ id: string; shotId: string }>) {
  return handle(async () => {
    const { id, shotId } = await params;
    const body = z.object({ slot: z.enum(["set", "keyframe", "video"]), generationId: z.string().optional(), mediaId: z.string().optional() }).parse(await req.json());
    if (body.generationId && body.slot !== "set") return useVersion(id, shotId, body.slot, body.generationId);
    if (body.mediaId) return attachUpload(id, shotId, body.slot, body.mediaId);
    throw new BadRequest("Falta un archivo o una versión disponible");
  });
}
