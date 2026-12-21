import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { runTemporalAudit } from "@/lib/generation/temporal-qc";

const Body = z.object({ generationId: z.string().optional() });

export async function POST(req: Request, { params }: Ctx<{ id: string; shotId: string }>) {
  return handle(async () => {
    const { id, shotId } = await params;
    const body = Body.parse(await req.json().catch(() => ({})));
    const generationId = body.generationId ?? "";
    return runTemporalAudit(id, shotId, generationId);
  });
}
