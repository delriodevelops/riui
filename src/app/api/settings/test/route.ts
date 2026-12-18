import { z } from "zod";
import { handle } from "@/lib/http/handle";
import { assertLocal } from "@/lib/http/origin";
import { makeLLM } from "@/lib/llm/providers";
import { llmPreset } from "@/lib/llm/presets";
import { BadRequest } from "@/lib/store/store";

/**
 * One tiny call that proves the saved connection works end to end, tool
 * calling included (the assistant and the intake need it).
 */
export async function POST(req: Request) {
  return handle(async () => {
    assertLocal(req);
    const { id } = z.object({ id: z.string() }).parse(await req.json());
    const preset = llmPreset(id);
    if (!preset) throw new BadRequest(`Proveedor desconocido: ${id}`);
    const llm = makeLLM(preset);
    if (!llm.available()) throw new BadRequest("Guarda primero la clave o la URL");
    const started = Date.now();
    try {
      const res = await llm.chat({
        system: "You are a connection test.",
        messages: [{ role: "user", content: "Call the ping tool with ok=true." }],
        tools: [{ name: "ping", description: "Answer the connection test.", parameters: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] } }],
        toolChoice: "ping",
        maxTokens: 200,
      });
      const tools = res.toolCalls.some((c) => c.name === "ping");
      return { ok: true, tools, model: llm.defaultModel, ms: Date.now() - started };
    } catch (e) {
      const msg = (e as Error).message;
      throw new BadRequest(/fetch failed|ECONNREFUSED/i.test(msg) ? `No responde ${preset.label}. ¿Está arrancado y en esa URL?` : msg);
    }
  });
}
