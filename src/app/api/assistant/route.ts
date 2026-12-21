import { z } from "zod";
import { handle } from "@/lib/http/handle";
import { runAssistant } from "@/lib/assistant/assistant";

const Msg = z.union([
  z.object({
    role: z.literal("user"), content: z.string(),
    images: z.array(z.object({ mime: z.string().max(80), data: z.string().max(12_000_000) })).max(4).optional(),
  }),
  z.object({
    role: z.literal("assistant"),
    content: z.string(),
    toolCalls: z.array(z.object({ id: z.string(), name: z.string(), arguments: z.record(z.string(), z.unknown()), signature: z.string().optional() })).optional(),
  }),
  z.object({ role: z.literal("tool"), toolCallId: z.string(), name: z.string(), content: z.string() }),
]);

export async function POST(req: Request) {
  return handle(async () => {
    const body = z.object({ projectId: z.string(), messages: z.array(Msg).min(1), provider: z.string().optional(), model: z.string().optional() }).parse(await req.json());
    return runAssistant(body.projectId, body.messages, body.provider, body.model);
  });
}
