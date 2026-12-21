import { z } from "zod";
import { handle } from "@/lib/http/handle";
import { assertLocal } from "@/lib/http/origin";
import { verifyToolCalling } from "@/lib/llm/capabilities";

/**
 * Verify that one model can actually call tools before saving/using it.
 * Uses the key/URL typed but not yet saved when provided. Result is cached per
 * provider + model so repeated checks are free.
 */
export async function POST(req: Request) {
  return handle(async () => {
    assertLocal(req);
    const body = z.object({
      id: z.string(),
      model: z.string().trim().min(1).max(200),
      apiKey: z.string().max(500).optional(),
      baseUrl: z.string().max(500).optional(),
    }).parse(await req.json());
    return verifyToolCalling(body.id, body.model, { apiKey: body.apiKey, baseUrl: body.baseUrl });
  });
}
