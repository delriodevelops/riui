import { z } from "zod";
import { handle } from "@/lib/http/handle";
import { assertLocal } from "@/lib/http/origin";
import { verifyToolCalling } from "@/lib/llm/capabilities";
import { llmPreset } from "@/lib/llm/presets";
import { BadRequest } from "@/lib/store/store";

/**
 * One tiny call that proves the saved connection works end to end, tool
 * calling included (the assistant and the intake need it).
 */
export async function POST(req: Request) {
  return handle(async () => {
    assertLocal(req);
    const body = z.object({ id: z.string(), model: z.string().trim().max(200).optional(), apiKey: z.string().max(500).optional(), baseUrl: z.string().max(500).optional() }).parse(await req.json());
    const preset = llmPreset(body.id);
    if (!preset) throw new BadRequest(`Proveedor desconocido: ${body.id}`);
    if (!body.model && !body.apiKey && !body.baseUrl) {
      const saved = (await import("@/lib/settings/settings")).llmConnection(body.id);
      if (!saved.apiKey && preset.needsKey) throw new BadRequest("Guarda primero la clave o la URL");
    }
    try {
      const result = await verifyToolCalling(body.id, body.model || (await import("@/lib/settings/settings")).llmConnection(body.id).model, {
        apiKey: body.apiKey,
        baseUrl: preset.editableBase ? body.baseUrl : undefined,
      });
      return { ok: true, tools: result.tools, model: result.model, ms: result.ms, ...(result.error ? { error: result.error } : {}) };
    } catch (e) {
      const msg = (e as Error).message;
      throw new BadRequest(/fetch failed|ECONNREFUSED/i.test(msg) ? `No responde ${preset.label}. ¿Está arrancado y en esa URL?` : msg);
    }
  });
}
