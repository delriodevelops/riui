import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { attachVoiceClip, generateCharacterVoice } from "@/lib/generation/voice";

/** Generate the reference clip ({model}) or attach one made elsewhere ({mediaId}). */
export async function POST(req: Request, { params }: Ctx<{ assetId: string }>) {
  return handle(async () => {
    const { assetId } = await params;
    const { model, mediaId } = z.object({ model: z.string().optional(), mediaId: z.string().optional() }).parse(await req.json().catch(() => ({})));
    return mediaId ? attachVoiceClip(assetId, mediaId) : generateCharacterVoice(assetId, model);
  });
}
