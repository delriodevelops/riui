import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { attachLine, generateLine } from "@/lib/generation/voice";

/** Read a dialogue line in its speaker's voice ({model}) or attach audio made elsewhere ({mediaId}). */
export async function POST(req: Request, { params }: Ctx<{ id: string; shotId: string }>) {
  return handle(async () => {
    const { id, shotId } = await params;
    const { index, model, mediaId } = z.object({ index: z.number().int().min(0), model: z.string().optional(), mediaId: z.string().optional() }).parse(await req.json());
    return mediaId ? attachLine(id, shotId, index, mediaId) : generateLine(id, shotId, index, model);
  });
}
