import { handle } from "@/lib/http/handle";
import { IMAGE_MODELS, VIDEO_MODELS, VOICE_MODELS } from "@/lib/providers/catalog";
import { providerStatus, voiceStatus } from "@/lib/providers/registry";
import { LLM_PROVIDERS } from "@/lib/llm/providers";

/** What is configured. Never returns keys, only whether each one is present. */
export async function GET() {
  return handle(async () => ({
    providers: providerStatus(),
    voices: voiceStatus(),
    llms: LLM_PROVIDERS.map((p) => ({ id: p.id, label: p.label, defaultModel: p.defaultModel, available: p.available() })),
    models: { image: IMAGE_MODELS, video: VIDEO_MODELS, voice: VOICE_MODELS },
  }));
}
