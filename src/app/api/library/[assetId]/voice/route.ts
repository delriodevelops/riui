import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { attachVoiceClip, attachVoiceSheet, generateCharacterVoice, voiceSheetPrompt } from "@/lib/generation/voice";

/** The speaking voice-sheet prompt (voicesheet stage 7) and what to attach to it. Spends nothing. */
export async function GET(_req: Request, { params }: Ctx<{ assetId: string }>) {
  return handle(async () => voiceSheetPrompt((await params).assetId));
}

/**
 * Generate the reference clip ({model}), attach one made elsewhere ({mediaId}),
 * or attach the generated speaking sheet video ({sheetMediaId}).
 */
export async function POST(req: Request, { params }: Ctx<{ assetId: string }>) {
  return handle(async () => {
    const { assetId } = await params;
    const { model, mediaId, sheetMediaId } = z
      .object({ model: z.string().optional(), mediaId: z.string().optional(), sheetMediaId: z.string().optional() })
      .parse(await req.json().catch(() => ({})));
    if (sheetMediaId) return attachVoiceSheet(assetId, sheetMediaId);
    return mediaId ? attachVoiceClip(assetId, mediaId) : generateCharacterVoice(assetId, model);
  });
}
