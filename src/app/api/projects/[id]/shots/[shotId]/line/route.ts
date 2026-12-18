import { z } from "zod";
import { handle, type Ctx } from "@/lib/http/handle";
import { generateLine } from "@/lib/generation/voice";

export async function POST(req: Request, { params }: Ctx<{ id: string; shotId: string }>) {
  return handle(async () => {
    const { id, shotId } = await params;
    const { index, model } = z.object({ index: z.number().int().min(0), model: z.string().optional() }).parse(await req.json());
    return generateLine(id, shotId, index, model);
  });
}
