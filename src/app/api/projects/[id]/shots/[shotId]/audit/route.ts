import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { confirmVisualAudit, quoteVisualAudit } from "@/lib/generation/visual-audit";

const Body = z.union([
  z.object({
    generationId: z.string(), provider: z.string().optional(), model: z.string().trim().max(200).optional(),
    judges: z.array(z.object({ provider: z.string().optional(), model: z.string().trim().max(200).optional() })).max(3).optional(),
  }),
  z.object({ quoteId: z.string() }),
]);
export async function POST(req: Request, { params }: Ctx<{ id: string; shotId: string }>) {
  return handle(async () => {
    const { id: projectId, shotId } = await params;
    const body = Body.parse(await req.json());
    return "quoteId" in body ? confirmVisualAudit(projectId, shotId, body.quoteId) : quoteVisualAudit({ projectId, shotId, ...body });
  });
}
