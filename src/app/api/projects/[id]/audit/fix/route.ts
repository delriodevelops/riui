import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { applyAuditFixes } from "@/lib/intake/complete-project";

const Body = z.object({
  itemIds: z.array(z.string()).min(1).max(200),
  provider: z.string().optional(),
  useLLM: z.boolean().optional(),
  cascade: z.boolean().optional(),
});

export async function POST(req: Request, { params }: Ctx<{ id: string }>) {
  return handle(async () => {
    const { id } = await params;
    const body = Body.parse(await req.json());
    return applyAuditFixes(id, body.itemIds, { provider: body.provider, useLLM: body.useLLM, cascade: body.cascade });
  });
}
