import { z } from "zod";
import { handle } from "@/lib/http/handle";
import { assertLocal } from "@/lib/http/origin";
import { makeLLM } from "@/lib/llm/providers";
import { getToolCapability } from "@/lib/llm/capabilities";
import { llmPreset } from "@/lib/llm/presets";
import { BadRequest } from "@/lib/store/store";

/**
 * The provider's own model list. Takes a key or URL typed but not yet saved,
 * so the user can pick a model before connecting. The key is used for this
 * request only.
 */
export async function POST(req: Request) {
  return handle(async () => {
    assertLocal(req);
    const body = z.object({ id: z.string(), apiKey: z.string().max(500).optional(), baseUrl: z.string().max(500).optional() }).parse(await req.json());
    const preset = llmPreset(body.id);
    if (!preset) throw new BadRequest(`Proveedor desconocido: ${body.id}`);
    try {
      const models = await makeLLM(preset, { apiKey: body.apiKey, baseUrl: preset.editableBase ? body.baseUrl : undefined }).listModels();
      return {
        models: await Promise.all(models.map(async (model) => ({
          ...model,
          tools: await getToolCapability(preset.id, model.id),
        }))),
      };
    } catch (e) {
      const msg = (e as Error).message;
      throw new BadRequest(/fetch failed|ECONNREFUSED/i.test(msg) ? `No responde ${preset.label}. ¿Está arrancado y en esa URL?` : msg);
    }
  });
}
