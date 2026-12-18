import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { generateCharacterVoice } from "@/lib/generation/voice";

export async function POST(req: Request, { params }: Ctx<{ assetId: string }>) {
  return handle(async () => {
    const { model } = z.object({ model: z.string().optional() }).parse(await req.json().catch(() => ({})));
    return generateCharacterVoice((await params).assetId, model);
  });
}
